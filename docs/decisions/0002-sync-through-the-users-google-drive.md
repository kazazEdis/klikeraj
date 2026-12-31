# 0002 — Sync through the user's own Google Drive

**Accepted**

People without technical knowledge should be able to keep their counters and ledgers beyond one browser. They will connect their own Google account with one button, and Klikeraj will keep a copy in their Drive. The [hosting decision](0001-free-frontend-only.md) stays in force: no Klikeraj account, server or database.

## Rules

1. The browser copy is written first. Klikeraj keeps working without a connection or an account.
2. Ask only for `drive.file`, which covers files that Klikeraj creates or the user picks.
3. Counters and ledgers save through [one storage layer](../../site/src/records.ts), so another provider can be added without changing the screens. Inventory keeps its transactional store. An inventory that only its owner uses syncs through the same Drive folder. One shared with coworkers stays in its Google Sheet, and existing sheets stay linked until the owner moves them. One login serves both, unless the sheet belongs to another Google account.
4. Never overwrite a change silently. Combine changes to different entries. When the same entry changed in two places, keep both and let the user choose.
5. Never upload the signing key of a loan ledger. Signed loans stay out of the first version.

## Accepted limits

Without a server, Google gives no lasting sign-in. The user signs in again when access expires, and nothing syncs while Klikeraj is closed. Live teamwork is weaker than with a hosted backend.

Google Drive documents no way to save a file only if it has not changed. Its older interface, version 2, does refuse a save based on an outdated version. Tests on a real account on 2026-12-31 confirmed this, including simultaneous saves and files up to 20 MB. Version 3 ignores the same condition and overwrites the file. Klikeraj therefore saves changed files through version 2. It also compares checksums before saving and still merges copies, so a change by Google brings back only a short risk between check and save.

Merging is safe because each of the owner's devices keeps a full copy. Employee devices keep none, so shared inventories stay in Sheets until [a file for them](../../site/src/equipment/file.ts) has passed its tests with two accounts. That file relies on the undocumented refusal alone, so the owner's browser checks it daily and stops shared saving if it fails.

## Alternatives

A backend run by Klikeraj would give smoother sync and teamwork, but Klikeraj would hold people's records and pay for their storage. Asking users to set up their own database does not suit people without technical knowledge.

## Status

Ledgers and inventories sync. Counters do not yet. The login is offered only at an address with `?drive`, such as `/ledgers/?drive`, until it covers counters and the owner has tried it with real Google accounts. That address opens the dialog itself, and the browser then keeps the button.
