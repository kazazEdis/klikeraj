# Ledger types and storage

Editable workflows, signed exchanges and inventory have separate persistence and trust models.

Start at the [ledger picker](../site/src/loans/Ledgers.tsx). [Workflows](../site/src/loans/workflow.ts) use local versioned entries. Spreadsheet exports omit photos. New ledgers start from proposed templates in the type menu. Keep the compact list and form layout, which the owner prefers over a card gallery. [Full backups](../site/src/loans/backup.ts) restore as a new ledger and carry the original password salt. A local manager password cannot enforce team access. [Signed exchanges](../site/src/loans/ledger.ts) bind steps to device keys. They do not prove identity or transfer money.

The [inventory guide](../docs/inventory.md) covers Google integration and recovery. Preserve [inventory namespaces](../site/src/equipment/inventories.ts) and [version history](../site/src/equipment/history.ts). The open ledger ID stays in `history.state`, never in the URL, so Back and reload work without sending it to the host. Forms with typed values register with [the unsaved guard](../site/src/unsaved.ts), which every in-app exit must respect. The [list order](../site/src/loans/order.ts) is a browser preference outside the ledger records. Test both legacy tracker URLs and the ledger picker when changing [navigation](../site/src/navigation.ts).
