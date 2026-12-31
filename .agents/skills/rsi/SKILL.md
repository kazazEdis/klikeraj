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

The [merge policy](../../../.claude/rsi/merge-policy.json) on main lets the agent that tested a pull request merge it when the verify check and an independent review pass on the exact head. Merging to main publishes the site. RSI is private and this repository is public, so never copy RSI code here.

1. Check out RSI at the revision in the policy. On Linux run `bash tools/setup-pwsh.sh` there and use the PowerShell path it prints.
2. Fetch main and the pull request branch. The branch must contain current main.
3. Start a fresh reviewer subagent. Give it the diff against main, the code and the purpose of the change, without your own reasoning or conclusions. Ask it to look for lost or exposed user data, broken old records and links, weakened or removed tests, mismatches between English and Croatian, and any effect on how the project is tested or built. For `package-lock.json`, ask it to check that only the described packages changed and that each comes from the npm registry with an integrity hash. It answers APPROVE, CHANGES or OWNER.
4. The answer must be OWNER when the change does something the owner did not ask for, such as a new look or feature, when it departs from the decision to stay free and static, or when it can delete existing users' data, sends their data somewhere new or asks for more access to their accounts.
5. Fix what the reviewer finds and review the new head again. Record every answer in a pull request comment: the line `Independent review: APPROVE <full head SHA>`, or the same with CHANGES or OWNER, and a short summary of the findings. Record the reviewer's real answer, never your own.
6. From an up-to-date checkout of main, run `pwsh -NoProfile -File .claude/rsi/Merge-RoutinePullRequest.ps1 -PullRequest N -ExpectedHead SHA -RsiRoot PATH` to see the decision. Add `-Execute` to merge.
7. Leave the pull request to the owner when the classification is protected or the review says OWNER. Protected means every file outside the policy's `openPaths`, which covers these rules, the checks and their settings and `package.json`. It also means the privacy and terms pages, the measurements, the decision to stay free and static, and server code for the host. Files under `.claude/` are protected too, so put merge notes on the pull request and not in the ledger.
8. If a run ends with the lock held, check whether the pull request merged before touching the `rsi/merge-lock` branch.
9. After a merge, check that the site still loads. If the change broke it, open a revert and take it through the same steps.
