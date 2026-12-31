# 0001 — Free for everyone, static frontend only

**Accepted**

Klikeraj is free for everyone, including businesses and organizations. All features are available without subscriptions, per-seat charges, paid upgrades or a Klikeraj account.

Klikeraj hosts only the static frontend and its public assets. Keeping records and infrastructure under users’ control lets the project offer the same software to everyone without taking custody of their data or funding a growing storage service.

## Where data lives

- **Personal use** works locally in the browser without an external account. Users manage their own exports and backups. Clearing browser storage can erase local records.
- **Organizations** choose and control any shared storage or backend they use. The browser connects directly to that service. The organization manages access, revocation, retention and recovery through its provider.

Users may choose services that charge for hosting or storage. Those charges are between the user and that provider. Local use must remain possible without buying a service.

## Rules for future changes

1. Keep the application deployable as static files. Do not add a Klikeraj-operated API, database, authentication service, file store, synchronization relay or backup service.
2. Keep ledger contents, photos, credentials and other private data out of requests to the static host, including URL paths and query strings. The hosting provider may process ordinary request metadata such as IP addresses when delivering the site.
3. Before connecting an external service, explain what data leaves the device and where it goes. Use the user's authorization. Never ship administrator credentials in the frontend.
4. Require the selected provider to enforce shared access permissions. Browser controls alone cannot enforce organization membership or revoke previously downloaded copies.
5. Keep data portable. Document export limitations, including any attachments or history users must back up separately.

## Storage choices

This decision applies across storage technologies. The current Google Sheets and Drive integration supports inventory prototyping. It does not commit the project to a permanent database provider. Any future integration must preserve the same ownership and hosting boundaries.
