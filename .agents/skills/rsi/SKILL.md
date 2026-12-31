---
name: rsi
description: Use for explicit Klikeraj RSI initiation, evidence review, or measurable improvement rounds.
---

# Klikeraj RSI

Use [kazazEdis/RSI](https://github.com/kazazEdis/RSI/tree/2bba94a1dbd03260977e11f1742f641745bd2ee1) as the protocol source. Set RSI_ROOT to a separate checkout. The reviewed revision is 2bba94a1dbd03260977e11f1742f641745bd2ee1. Review protocol changes before upgrading, and change the revision in the [merge policy](../../../.claude/rsi/merge-policy.json) with it.

1. Read upstream AGENTS.md, commands/rsi-initiator.md, definitions/rsi-improver.md and lessons/rsi.md. Recover the project objective from [analysis](../../../.claude/rsi/analysis.md), [ledger](../../../.claude/rsi/ledger.md) and [metrics](../../../docs/KPIS.md).
2. Detect initiation, pending proposal or active config using the upstream guide. Keep proposals inactive pending owner confirmation. Never infer merge permission from another repo.
3. Reproduce the baseline with npm run verify and npm run metrics. Use synthetic fixtures only. Preserve the free static hosting decision and existing storage compatibility.
4. For active rounds use the upstream coordinator, independent blind critic and source verifier procedures. Reserve evidence before trials. Record outcomes, rejected approaches and spent folds in the project ledger. Without the required harness or independent review, report the gap and do not claim a promotion.

## Merge a routine pull request

The [merge policy](../../../.claude/rsi/merge-policy.json) on main lets the agent that tested a routine pull request merge it when the verify check passes on the exact head. Merging to main publishes the site. RSI is private and this repository is public, so never copy RSI code here.

1. Check out RSI at the revision in the policy. On Linux run `bash tools/setup-pwsh.sh` there and use the PowerShell path it prints.
2. Fetch main and the pull request branch. The branch must contain current main.
3. From an up-to-date checkout of main, run `pwsh -NoProfile -File .claude/rsi/Merge-RoutinePullRequest.ps1 -PullRequest N -ExpectedHead SHA -RsiRoot PATH` to see the decision. Add `-Execute` to merge.
4. Leave the pull request to the owner when the decision is not ready because of its classification. That covers app code, the home page, styles, build and test files, project notes and rules, and the privacy and terms pages.
5. If a run ends with the lock held, check whether the pull request merged before touching the `rsi/merge-lock` branch.
