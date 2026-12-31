---
name: rsi
description: Use for explicit Klikeraj RSI initiation, evidence review, or measurable improvement rounds.
---

# Klikeraj RSI

Use [kazazEdis/RSI](https://github.com/kazazEdis/RSI/tree/463d9f9394c001e6255b97dc3a3c4f3c5dbc70ca) as the protocol source. Set RSI_ROOT to a separate checkout. The reviewed revision is 463d9f9394c001e6255b97dc3a3c4f3c5dbc70ca. Review protocol changes before upgrading.

1. Read upstream AGENTS.md, commands/rsi-initiator.md, definitions/rsi-improver.md and lessons/rsi.md. Recover the project objective from [analysis](../../../.claude/rsi/analysis.md), [ledger](../../../.claude/rsi/ledger.md) and [metrics](../../../docs/KPIS.md).
2. Detect initiation, pending proposal or active config using the upstream guide. Keep proposals inactive pending owner confirmation. Never infer merge permission from another repo.
3. Reproduce the baseline with npm run verify and npm run metrics. Use synthetic fixtures only. Preserve the free static hosting decision and existing storage compatibility.
4. For active rounds use the upstream coordinator, independent blind critic and source verifier procedures. Reserve evidence before trials. Record outcomes, rejected approaches and spent folds in the project ledger. Without the required harness or independent review, report the gap and do not claim a promotion.
