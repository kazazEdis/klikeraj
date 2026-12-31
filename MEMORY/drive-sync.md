# Google Drive sync for ledgers

Ledgers combine by joining entry versions, so no device can overwrite another's work.

[The decision](../docs/decisions/0002-sync-through-the-users-google-drive.md) sets the rules. [Merging](../site/src/sync/merge.ts) treats a ledger as a set of entry versions named by entry ID and start time. Any change to an entry must therefore create a new version. Undo records the removed version in `dropped`, or another device would bring it back. The newest saved fields and steps win, and those still used by entries are kept.

[The sync](../site/src/sync/ledgers.ts) keeps one file per ledger and one per photo. It checks the file again just before an upload and merges first if another device was faster. A file missing in Drive never deletes a local ledger. Only a deletion made in Klikeraj does, and only where nothing newer was saved. An unreadable file is reported and never overwritten.

[The session](../site/src/sync/session.ts) keeps the token in memory and waits while a form is open. The login lives in [its own dialog](../site/src/sync/Account.tsx) and [a gate](../site/src/sync/gate.ts) decides who sees it. The tests use a simulated Drive. Google's real sign-in and Drive have not been tried from a cloud session.
