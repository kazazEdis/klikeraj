# Offline test of the merge adapter. GitHub is mocked. Without -RsiRoot, small stand-ins replace the private RSI scripts.
param([string] $RsiRoot)
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) "klikeraj-merge-test-$([guid]::NewGuid())"
$project = Join-Path $fixture 'project'
$adapter = Join-Path $project '.claude/rsi/Merge-RoutinePullRequest.ps1'

function Invoke-Git {
    $root, $rest = $args
    $output = & git -C $root -c user.name=fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false @rest
    if ($LASTEXITCODE -ne 0) { throw "Git fixture failed: $rest" }
    $output
}
function Save-Commit {
    param([string] $Root, [string] $Path, [string] $Text)
    $file = Join-Path $Root $Path
    $null = New-Item -ItemType Directory -Path (Split-Path $file) -Force
    Set-Content -LiteralPath $file -Value $Text
    Invoke-Git $Root add .
    Invoke-Git $Root commit -qm $Path
    Invoke-Git $Root rev-parse HEAD
}
function global:gh {
    $global:LASTEXITCODE = 0
    $state = $global:mergeFixture
    $line = $args -join ' '
    $state.calls.Add($line)
    $body = switch -Regex ($line) {
        'pulls/7/merge ' {
            if ($line -notmatch "sha=$($state.head) ") { throw 'The merge did not name the tested head.' }
            @{ merged = $true; sha = 'd' * 40 }
            break
        }
        'issues/7/comments' { , @($state.comments); break }
        'pulls/7/reviews' { , @($state.reviews); break }
        'pulls/7$' {
            $repo = @{ full_name = 'kazazEdis/klikeraj' }
            @{ number = 7; state = 'open'; draft = $false; mergeable = $true; user = @{ login = 'kazazEdis' }
                base = @{ ref = 'main'; sha = $state.base; repo = $repo }; head = @{ ref = 'topic'; sha = $state.head; repo = $repo } }
            break
        }
        'ref/heads/main$' { @{ object = @{ sha = $state.main } }; break }
        'matching-refs' {
            if ($state.lock) { , @(@{ ref = 'refs/heads/rsi/merge-lock'; object = @{ sha = 'e' * 40 } }) } else { , @() }
            break
        }
        'git/commits/e+$' { @{ message = $state.lock }; break }
        'git/commits/d+$' { @{ parents = @(@{ sha = $state.parent }, @{ sha = $state.head }) }; break }
        'check-runs' {
            @{ check_runs = @(@{ name = 'verify'; head_sha = $state.head; status = 'completed'; conclusion = $state.conclusion
                        app = @{ id = 15368 }; check_suite = @{ id = 5 } }) }
            break
        }
        'actions/runs' { @{ workflow_runs = @(@{ workflow_id = 475562084; event = 'pull_request'; head_sha = $state.head; check_suite_id = 5 }) }; break }
        '^api user$' { @{ login = 'kazazEdis' }; break }
        default { throw "Unexpected GitHub call: $line" }
    }
    ConvertTo-Json -InputObject $body -Depth 8
}
function New-Verdict {
    param([string] $Verdict, [string] $Head, [string] $Login = 'kazazEdis')
    @{ user = @{ login = $Login }; body = "Independent review: $Verdict $Head`r`n`r`nNothing blocking." }
}
function Assert-Run {
    param([string] $Label, [int] $Exit, [string] $Match, [string] $Head = $script:routine, [hashtable] $Change = @{}, [switch] $Execute, [string[]] $Lock = @())
    $global:mergeFixture = @{ base = $script:base; main = $script:base; head = $Head; parent = $script:base; conclusion = 'success'; reviews = @(); lock = ''
        comments = @(New-Verdict 'APPROVE' $Head)
        calls = [Collections.Generic.List[string]]::new(); locks = [Collections.Generic.List[string]]::new() }
    foreach ($key in $Change.Keys) { $global:mergeFixture[$key] = $Change[$key] }
    $global:LASTEXITCODE = 0
    try {
        $text = (& $adapter -PullRequest 7 -ExpectedHead $Head -RsiRoot $script:rsi -Repository $project -Execute:$Execute) -join "`n"
        $code = $LASTEXITCODE
    } catch {
        $text = $_.Exception.Message
        $code = 2
    }
    if ($code -ne $Exit -or $text -notmatch $Match) { throw "$Label. Expected exit $Exit and '$Match', got exit $code and: $text" }
    if (($global:mergeFixture.locks -join ',') -cne ($Lock -join ',')) { throw "$Label. Lock steps were: $($global:mergeFixture.locks -join ',')" }
    $merged = [bool]($global:mergeFixture.calls -match 'pulls/7/merge ')
    if ($merged -and !$Execute) { throw "$Label. A dry run called the merge API." }
}

try {
    $null = New-Item -ItemType Directory -Path $project
    if ($RsiRoot) { $script:rsi = (Resolve-Path $RsiRoot).ProviderPath }
    else {
        $script:rsi = Join-Path $fixture 'rsi'
        $null = New-Item -ItemType Directory -Path $script:rsi
        Invoke-Git $script:rsi init -q -b main
        $null = Save-Commit $script:rsi 'Get-RsiPullRequestScope.ps1' @'
param($BaseSha, $HeadSha, $TargetPath, $ProtectedPath, $Repository, [switch] $NoPromotionTargets)
$paths = @(git -C $Repository diff --name-only $BaseSha $HeadSha)
$kind = if ($TargetPath -or $NoPromotionTargets) { 'routine-candidate' } else { 'unclassified' }
foreach ($path in $paths) {
    if ($TargetPath | Where-Object { $path -eq $_ -or $path.StartsWith("$_/") }) { $kind = 'promotion-candidate' }
    if ($ProtectedPath | Where-Object { $path -eq $_ -or $path.StartsWith("$_/") }) { $kind = 'protected' }
}
@{ baseSha = $BaseSha; headSha = $HeadSha; classification = $kind } | ConvertTo-Json
'@
        $null = Save-Commit $script:rsi 'Get-RsiMergeDecision.ps1' @'
param($Policy, $PullRequest, $Scope, $Reviews, $Checks, $WorkflowRuns, $Merger)
$ready = $Policy.enabled -and $Merger -in $Policy.mergeActors -and $Scope.classification -eq 'routine-candidate' -and
    $Checks[0].conclusion -eq 'success' -and !($Reviews | Where-Object { $_.state -eq 'CHANGES_REQUESTED' })
@{ ready = [bool]$ready; classification = $Scope.classification; baseSha = $Scope.baseSha } | ConvertTo-Json
'@
        $null = Save-Commit $script:rsi 'Invoke-RsiAtomicPush.ps1' @'
function Enter-RsiGitLock { param($Repository, $Remote, $Ref, $Base, $Released) $global:mergeFixture.locks.Add('take'); 'f' * 40 }
function Exit-RsiGitLock { param($Repository, $Remote, $Ref, $Sha) $global:mergeFixture.locks.Add('release') }
'@
    }
    $revision = Invoke-Git $script:rsi rev-parse HEAD

    Invoke-Git $project init -q -b main
    $policy = Get-Content -Raw (Join-Path $PSScriptRoot 'merge-policy.json') | ConvertFrom-Json -AsHashtable
    $policy.rsiRevision = $revision
    $null = Save-Commit $project '.claude/rsi/merge-policy.json' ($policy | ConvertTo-Json -Depth 5)
    Copy-Item (Join-Path $PSScriptRoot 'Merge-RoutinePullRequest.ps1') $adapter
    $script:base = Save-Commit $project 'README.md' 'base'

    Invoke-Git $project switch -qc topic
    $script:routine = Save-Commit $project 'site/guides/index.html' 'text'
    Assert-Run 'A change with passing tests and an approved review is ready' 0 '"ready": true'
    Assert-Run 'Failed tests block' 1 '"ready": false' -Change @{ conclusion = 'failure' }
    Assert-Run 'A changes request blocks' 1 '"ready": false' -Change @{ reviews = @(@{ id = 1; state = 'CHANGES_REQUESTED'; user = @{ login = 'someone' }; submitted_at = '2026-01-01T00:00:00Z' }) }
    Assert-Run 'A moved main blocks' 2 'not based on current main' -Change @{ main = 'c' * 40 }
    $old = New-Verdict 'APPROVE' $script:base
    $yes = New-Verdict 'APPROVE' $script:routine
    foreach ($case in @(@('No review', 'missing', @()), @('A review of an older head', 'missing', @($old)),
            @('A review by someone else', 'missing', @(New-Verdict 'APPROVE' $script:routine 'stranger')),
            @('A later request for changes', 'CHANGES', @($yes, (New-Verdict 'CHANGES' $script:routine))),
            @('Two verdicts in one comment', 'CHANGES', @(@{ user = $yes.user; body = "$($yes.body)`n$((New-Verdict 'CHANGES' $script:routine).body)" })),
            @('A review that defers to the owner', 'OWNER', @(New-Verdict 'OWNER' $script:routine)))) {
        Assert-Run "$($case[0]) blocks" 1 "review of this head is: $($case[1])" -Change @{ comments = $case[2] }
    }
    foreach ($case in @(@('site/src/App.css', 0, 'routine-candidate'), @('site/index.html', 0, 'routine-candidate'), @('MEMORY/site.md', 0, 'routine-candidate'),
            @('package-lock.json', 0, 'routine-candidate'), @('package.json', 1, 'protected'), @('scripts/metrics.mjs', 1, 'protected'),
            @('.agents/skills/rsi/SKILL.md', 1, 'protected'), @('.npmrc', 1, 'protected'), @('.node-version', 1, 'protected'), @('vite.config.ts', 1, 'protected'),
            @('vitest.config.mjs', 1, 'protected'), @('functions/api.js', 1, 'protected'), @('public/_worker.js', 1, 'protected'), @('sitemap/x.txt', 1, 'protected'),
            @('docs/decisions/0001-free-frontend-only.md', 1, 'protected'), @('site/hr/privacy/index.html', 1, 'protected'))) {
        Invoke-Git $project switch -q --detach $script:base
        Assert-Run "Scope of $($case[0])" $case[1] "`"classification`": `"$($case[2])`"" -Head (Save-Commit $project $case[0] 'x')
    }
    if (!$RsiRoot) {
        Assert-Run 'Failed tests never take the lock' 1 '"ready": false' -Execute -Change @{ conclusion = 'failure' }
        Assert-Run 'A missing review never takes the lock' 1 'is: missing' -Execute -Change @{ comments = @() }
        Assert-Run 'Execute merges the tested head' 0 '"merged": true' -Execute -Lock 'take', 'release'
        Assert-Run 'A released lock is reused' 0 '"merged": true' -Execute -Change @{ lock = 'RSI merge lock released 1' } -Lock 'take', 'release'
        Assert-Run 'A held lock blocks' 2 'Another run holds' -Execute -Change @{ lock = 'RSI merge lock 1' }
        Assert-Run 'An unexpected merge keeps the lock' 2 'does not join the tested base' -Execute -Change @{ parent = 'c' * 40 } -Lock 'take'
        Add-Content (Join-Path $script:rsi 'Get-RsiMergeDecision.ps1') '# edited'
        Assert-Run 'Edited RSI scripts are refused' 2 'differs from the trusted revision'
        Invoke-Git $script:rsi checkout -q -- .
        Add-Content $adapter '# edited'
        Assert-Run 'An edited adapter is refused' 2 'differs from the trusted revision'
        Invoke-Git $project checkout -q -- .
        Invoke-Git $project switch -q --detach $script:base
        $script:base = Save-Commit $project '.claude/rsi.yml' 'active'
        Assert-Run 'An active RSI config needs target paths' 2 'must list its target paths' -Head (Save-Commit $project 'README.md' 'x')
    }
    'PASS: merge adapter'
} finally {
    Remove-Item function:global:gh -ErrorAction SilentlyContinue
    Remove-Variable mergeFixture -Scope Global -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $fixture -Recurse -Force -ErrorAction SilentlyContinue
}
