# Project decisions

- [0001 — Free for everyone, static frontend only](decisions/0001-free-frontend-only.md) is accepted.
- [0002 — Sync through the user's own Google Drive](decisions/0002-sync-through-the-users-google-drive.md) is accepted. Ledgers and inventories sync behind `?drive`. Counters do not sync yet.
- **RSI setup is proposed.** Track all three [measurements](KPIS.md). Memory integrity and bilingual route pairing currently pass across the available set. Start with initial JavaScript weight because it has measurable room for improvement. Retain the other two as guards and revisit them as evidence grows. The owner selected all three equally. This ordering is a working proposal. No automatic promotion is enabled.
- **Pull requests merge on passing tests and an independent review.** This includes app code. The [merge policy](../.claude/rsi/merge-policy.json) names the paths that still need the owner. It does not activate the RSI proposal.
