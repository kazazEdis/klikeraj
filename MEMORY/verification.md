# Verification and improvement

Use the project verification command and compare measurements against the same build settings.

The [npm scripts](../package.json) define verification. Run npm run verify followed by npm run metrics. Keep [RSI measurements](../docs/KPIS.md) separate from [round decisions](../.claude/rsi/ledger.md). A green regression suite alone does not establish a successful RSI round.
