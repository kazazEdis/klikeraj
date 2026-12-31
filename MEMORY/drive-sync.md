# Google Drive sync for ledgers and inventories

Records combine by joining entry versions, so no device can overwrite another's work.

[The decision](../docs/decisions/0002-sync-through-the-users-google-drive.md) sets the rules. [Merging](../site/src/sync/merge.ts) treats a ledger as a set of entry versions named by entry ID and start time. Any change to an entry must therefore create a new version. Undo records the removed version in `dropped`, or another device would bring it back. The newest saved fields and steps win, and those still used by entries are kept.

[The sync](../site/src/sync/ledgers.ts) keeps one file per ledger and one per photo. Replacing a file goes through [Drive version 2](../site/src/sync/drive.ts) with an `If-Match` version, which real Drive refuses with 412 when another device was faster. Then the copies are merged first. Version 3 ignores that condition, so never use it to replace a file. The version comes from the file's details, not from a download. Downloads are compared with the listed checksum, because merging an old copy into a new version would undo a change. A file missing in Drive never deletes a local ledger. Only a deletion made in Klikeraj does, and only where nothing newer was saved. An unreadable file is reported and never overwritten.

[Inventories](../site/src/sync/inventories.ts) keep one file each, and [a merge per item](../site/src/equipment/branches.ts) joins chains of versions. When two devices extended the same chain, one is set aside until the user decides. A restored backup starts a new era that replaces older copies on devices already in step. An inventory linked to a sheet writes only the sheet's ID to Drive, so other devices can say where it lives. The People list stays on the device. All Drive access goes through [one interface](../site/src/sync/drive.ts).

Ledgers and the inventory share [one login](../site/src/login.ts), kept in memory. The inventory holds [a separate session](../site/src/equipment/useOwnerSession.ts) only when its sheet belongs to another account. The header must not say Synced while the open inventory is paused. Employee invitations never use this login.

[The session](../site/src/sync/session.ts) waits while a form is open. The login lives in [its own dialog](../site/src/sync/Account.tsx) and [a gate](../site/src/sync/gate.ts) decides who sees it. The tests use [a simulated Drive](../site/src/sync/simulated.ts) that answers as real Drive did in tests on 2026-12-31. Those ran from a private script in one Google account, not from a browser or with two accounts.
