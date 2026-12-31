# Product and data ownership

Every feature stays free and the operator serves only static frontend files.

The [accepted decision](../docs/decisions/0001-free-frontend-only.md) governs storage and hosting. Local use requires no account. A user who connects a service controls that service and its costs. Sheets serves inventories shared with coworkers. Counters and ledgers will [sync through the user's own Google Drive](../docs/decisions/0002-sync-through-the-users-google-drive.md). Ledgers and inventories sync for browsers that opened the login with `?drive`. Counters do not sync yet. The login must say that Klikeraj receives no data and what is not included.
