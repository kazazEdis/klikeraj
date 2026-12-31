<#
.SYNOPSIS
  Check a pull request against the merge policy on main, and merge it with -Execute.
.DESCRIPTION
  The gate rules come from a private RSI checkout at the revision that the policy pins. This public
  repository holds only the policy and this adapter. Fetch the pull request's base and head first.
  Every pull request also needs an independent review of its exact head, recorded in a comment by a merge
  actor. That comment is the agent's own statement. GitHub does not verify who reviewed.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [ValidateRange(1, [int]::MaxValue)] [int] $PullRequest,
    [Parameter(Mandatory)] [ValidatePattern('^[0-9a-f]{40}$')] [string] $ExpectedHead,
    [Parameter(Mandatory)] [string] $RsiRoot,
    [string] $Repository = (Get-Location).Path,
    [switch] $Execute
)
# No strict mode here: it would also apply to the RSI scripts, which read optional fields.
$ErrorActionPreference = 'Stop'
$name = 'kazazEdis/klikeraj'
$endpoint = "repos/$name"
$remote = "https://github.com/$name.git"
$lockRef = 'refs/heads/rsi/merge-lock'

function Read-GitHub {
    param([string[]] $Arguments)
    $result = & gh api @Arguments
    if ($LASTEXITCODE -ne 0) { throw "GitHub API request failed: $($Arguments -join ' ')" }
    ($result -join "`n") | ConvertFrom-Json -AsHashtable -NoEnumerate
}

function Read-Git {
    param([string] $Root, [string[]] $Arguments)
    $result = & git --no-replace-objects -C $Root @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Git failed: $($Arguments -join ' ')" }
    $result
}

function Assert-Unchanged {
    param([string] $Root, [string] $Revision, [string] $Path, [string] $File)
    if ((Read-Git $Root @('rev-parse', "${Revision}:$Path")) -ne (Read-Git $Root @('hash-object', "--path=$Path", $File))) {
        throw "$Path differs from the trusted revision $Revision."
    }
}

function Assert-OnePage {
    # Refuse rather than decide on a partial list.
    param([object[]] $Items, [string] $Label)
    if ($Items.Count -ge 100) { throw "Too many $Label to check in one page." }
}

function Read-Decision {
    $pr = Read-GitHub @("$endpoint/pulls/$PullRequest")
    if ($pr.head.sha -ne $ExpectedHead) { throw 'The pull request head moved. Check the new head first.' }
    $base = $pr.base.sha
    if ((Read-GitHub @("$endpoint/git/ref/heads/main")).object.sha -ne $base) { throw 'The pull request is not based on current main.' }

    $policy = (Read-Git $Repository @('show', "${base}:.claude/rsi/merge-policy.json")) -join "`n" | ConvertFrom-Json -AsHashtable
    if ($policy.repository -cne $name -or $policy.routineApproval -cne 'tests-only' -or $policy.mergeTransport -cne 'agent-api') {
        throw 'The policy on main does not match this adapter.'
    }
    if ($policy.targetPaths -isnot [array] -or $policy.protectedPaths -isnot [array] -or
        $policy.openPaths -isnot [array] -or !$policy.openPaths.Count) {
        throw 'The policy must list targetPaths, openPaths and protectedPaths.'
    }
    foreach ($path in @($policy.targetPaths) + @($policy.openPaths) + @($policy.protectedPaths)) {
        if ($path -isnot [string] -or !$path.Trim() -or $path -match '^[\\/]|(^|/)\.\.?(/|$)|[\\*?\[\]:]') { throw 'The policy contains an invalid path.' }
    }
    # An active RSI config names promotion targets, and promotions need RSI's own gate.
    if (!$policy.targetPaths.Count -and (Read-Git $Repository @('ls-tree', '--name-only', $base, '--', '.claude/rsi.yml'))) {
        throw 'RSI is active on main, so the policy must list its target paths.'
    }
    Assert-Unchanged $Repository $base '.claude/rsi/Merge-RoutinePullRequest.ps1' $PSCommandPath
    foreach ($script in 'Get-RsiPullRequestScope.ps1', 'Get-RsiMergeDecision.ps1', 'Invoke-RsiAtomicPush.ps1') {
        Assert-Unchanged $RsiRoot $policy.rsiRevision $script (Join-Path $RsiRoot $script)
    }

    # A file outside the open paths is protected, so a new config file cannot quietly change the checks.
    $mergeBase = Read-Git $Repository @('merge-base', $base, $ExpectedHead)
    $changed = @(Read-Git $Repository @('-c', 'core.quotePath=false', 'diff', '--no-renames', '--name-only', $mergeBase, $ExpectedHead, '--'))
    $closed = @($changed | Where-Object {
        $path = $_
        !($policy.openPaths | Where-Object { $path -ceq $_ -or $path.StartsWith("$_/", [StringComparison]::Ordinal) })
    })

    $scope = & (Join-Path $RsiRoot 'Get-RsiPullRequestScope.ps1') -BaseSha $base -HeadSha $ExpectedHead `
        -TargetPath $policy.targetPaths -ProtectedPath (@($policy.protectedPaths) + $closed) -NoPromotionTargets:(!$policy.targetPaths.Count) -Repository $Repository | ConvertFrom-Json -AsHashtable
    $reviews = @(Read-GitHub @("$endpoint/pulls/$PullRequest/reviews?per_page=100") | ForEach-Object { $_ })
    $checks = @((Read-GitHub @("$endpoint/commits/$ExpectedHead/check-runs?filter=latest&per_page=100")).check_runs)
    $runs = @((Read-GitHub @("$endpoint/actions/runs?head_sha=$ExpectedHead&event=pull_request&per_page=100")).workflow_runs)
    $comments = @(Read-GitHub @("$endpoint/issues/$PullRequest/comments?per_page=100") | ForEach-Object { $_ })
    Assert-OnePage $comments 'comments'
    Assert-OnePage $reviews 'reviews'
    Assert-OnePage $checks 'checks'
    Assert-OnePage $runs 'workflow runs'
    $result = & (Join-Path $RsiRoot 'Get-RsiMergeDecision.ps1') -Policy $policy -PullRequest $pr -Scope $scope -Reviews $reviews `
        -Checks $checks -WorkflowRuns $runs -Merger (Read-GitHub @('user')).login | ConvertFrom-Json -AsHashtable
    # The newest verdict on this exact head counts. GitHub lists comments oldest first.
    $verdict = 'missing'
    foreach ($comment in $comments) {
        if ($comment.user.login -notin $policy.mergeActors) { continue }
        foreach ($match in [regex]::Matches($comment.body, "(?m)^Independent review: (APPROVE|CHANGES|OWNER) $ExpectedHead\r?$")) {
            $verdict = $match.Groups[1].Value
        }
    }
    $result.independentReview = $verdict
    if ($verdict -cne 'APPROVE') {
        $result.ready = $false
        $result.reasons = @($result.reasons | Where-Object { $_ }) + "The independent review of this head is: $verdict."
    }
    $result
}

$decision = Read-Decision
if (!$decision.ready -or !$Execute) {
    $decision | ConvertTo-Json -Depth 6
    exit ($decision.ready ? 0 : 1)
}

# One merge at a time. A lock is released by a marker commit, because cloud sessions cannot delete branches.
. (Join-Path $RsiRoot 'Invoke-RsiAtomicPush.ps1')
$released = ''
foreach ($ref in @(Read-GitHub @("$endpoint/git/matching-refs/heads/rsi/merge-lock") | ForEach-Object { $_ })) {
    if ($ref.ref -cne $lockRef) { continue }
    $released = $ref.object.sha
    if ((Read-GitHub @("$endpoint/git/commits/$released")).message -cnotlike 'RSI merge lock released *') { throw "Another run holds $lockRef." }
}
$lock = Enter-RsiGitLock -Repository $Repository -Remote $remote -Ref $lockRef -Base $decision.baseSha -Released $released
$keepLock = $false
try {
    $again = Read-Decision
    if (!$again.ready -or $again.baseSha -ne $decision.baseSha) { throw 'The evidence changed. Check the pull request again.' }
    # From here an unclear answer may hide a completed merge, so the lock stays until the result is verified.
    $keepLock = $true
    $merge = Read-GitHub @('-X', 'PUT', "$endpoint/pulls/$PullRequest/merge", '-f', "sha=$ExpectedHead", '-f', 'merge_method=merge')
    if (!$merge.merged) { throw 'GitHub did not confirm the merge.' }
    $parents = @((Read-GitHub @("$endpoint/git/commits/$($merge.sha)")).parents | ForEach-Object { $_.sha })
    if (($parents -join ' ') -cne "$($decision.baseSha) $ExpectedHead") { throw "Merge $($merge.sha) does not join the tested base and head." }
    $keepLock = $false
    [ordered]@{ pullRequest = $PullRequest; merged = $true; mergeSha = $merge.sha; baseSha = $decision.baseSha; headSha = $ExpectedHead } | ConvertTo-Json
} finally {
    if ($keepLock) { [Console]::Error.WriteLine("The lock stays at $lockRef ($lock). Check pull request $PullRequest before releasing it.") }
    else { Exit-RsiGitLock -Repository $Repository -Remote $remote -Ref $lockRef -Sha $lock }
}
exit 0
