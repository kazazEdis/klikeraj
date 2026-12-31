# Inventory and Google integration

The canonical routes are `/inventory-tracker/` and `/hr/inventory-tracker/`. Cloudflare Pages uses `public/_redirects` to permanently redirect old equipment links. Keep the legacy QR prefix in the scanner for printed labels.

Open **Ledgers** and select an existing inventory or choose **New ledger → Inventory tracker**. Legacy links to `/inventory-tracker/` still work. Each named inventory has an independent IndexedDB register. Counter exports and read-only snapshots exclude the register.

A tag identifies an individual item. Several items can share one model. Single entry, list review and CSV imports reuse the first registered spelling for names that differ only by case, Unicode composition or spacing. For similar names, select a suggestion or confirm **Keep as a separate model**. Selecting a suggestion in a batch updates every copy of that spelling in the batch. Existing records and historical versions stay unchanged.

**Import & export → Model summary** provides a current snapshot by normalized model name. Available, checked out and on hold add up to the number of items. A spelling variant count above one indicates inconsistent existing labels. The model key is derived from the name and changes on rename. Use the tag for item history and the version ID for individual SCD2 records.

For CSV imports, use UTF-8 with a header and three columns.

```csv
Tag,Model,Serial
01,Drill,00010043
02,Drill,00010047
```

Record a worker or crew at checkout. Each inspection has a timestamp, condition, optional note and optional photo. The app converts photos to JPEG with a maximum edge of 1600 pixels. Returning a damaged tool blocks checkout until **Edit tool** clears the repair hold. Open a tool’s history to compare or download images. The status and handoff CSV reports exclude image bytes. Use **Import & export → Back up register with photos** to move everything between devices. Backups contain personal information. Store them privately and protect the device with a screen lock. Clearing site data deletes the local register.

## Optional Google connection

An inventory that only you use can sync through the header login to your Drive folder, without a spreadsheet. See the [decision](decisions/0002-sync-through-the-users-google-drive.md). Use a Google Sheet to work with coworkers. To leave a sheet, log in, open Google Sheets and choose Move to my Google Drive. The sheet stays unchanged, and coworkers' later changes to it no longer reach the inventory.

1. Choose or create a project in [Google Cloud](https://console.cloud.google.com/projectselector2/home/dashboard). Enable the [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) and [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) in that project.
2. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure branding with the app name Klikeraj and your support and contact email. For personal testing use External in Testing and add your account under Audience → Test users. For organization-only access, use Internal if your Workspace supports it. Under Data Access add only `https://www.googleapis.com/auth/drive.file`.
3. Under [Clients](https://console.cloud.google.com/auth/clients), create a **Web application** client. Add the exact authorized JavaScript origin `https://klikeraj.com`. Optionally add `http://localhost:3000` for local Vite development. Do not include a trailing slash, path or fragment. The popup token flow needs no redirect URI.
4. Set `VITE_GOOGLE_CLIENT_ID` in Cloudflare Pages → klikeraj → Settings → Variables and Secrets for Production, then rebuild. For development put that variable in `.env.local` and restart Vite. Never put a client secret or refresh token in frontend code, build variables or chat.
5. Sign in, create a private spreadsheet and save its URL. On a second device use the same Google account and client, paste the app-created spreadsheet URL and load it.

An empty register can create a private spreadsheet. To use an existing workbook, choose it with Picker or paste its URL. Confirm before creating a new Inventory tab. The app preserves other tabs, but Drive permissions apply to the entire workbook. Never share a workbook containing unrelated confidential information. The URL grants no access on its own.

## Sharing one equipment register

Each register has its own administrator. Use a single Google account that owns both the spreadsheet and the photo folder in My Drive. Keep both in private locations. Shared drives do not have individual owners.

1. Open Equipment → Google Sheets, sign in and create or load your register. Close the dialog and wait for sync.
2. Open Share, enter an employee’s Google account and choose Grant access. Review existing access first. Remove any domain, group or public links in Drive. If one file is already shared with the employee, review the existing permission in Drive before changing it.
3. Choose Email invitation to open a draft in your email app, or Copy link and send it privately. The link identifies the sheet and folder. Google checks access to both. The employee signs in, selects the shared resources if prompted and can scan, check out or return tools with condition photos.
4. Choose Share → Revoke to remove direct permissions on both resources. Review any partial failures and inherited or separate grants in Drive. The employee view checks access before saving, on focus and on interaction. It clears on loss of access or connectivity. It does not save the register in local equipment storage.
5. After migration, invite staff to the new inventory and remove access to the old one separately.

Use trusted staff only. The employee view limits controls to handoffs. Google grants editors full access to the underlying data, including names, signatures, history and photos. The app disables further sharing by editors on both resources when inviting. Editors may still copy or change data directly. Employees can own photos they upload to My Drive. Revocation cannot recall those files or existing copies. Back up important evidence under the owner account.

For first-time file selection, enable [Google Picker API](https://console.cloud.google.com/apis/library/picker.googleapis.com) in the OAuth project. Create a browser API key restricted to Google Picker API and the website referrer `https://klikeraj.com/*`. Set `VITE_GOOGLE_PICKER_KEY` in Cloudflare Pages production and rebuild. This key is visible in the frontend. While OAuth is in Testing, add the owner and invited account to Test users. Verify both photo uploads from the owner account, then revoke and retry the link from the employee account before wider rollout.

## History and automatic sync

IndexedDB and Google Sheets use one SCD Type 2 table. Each tag has one current row. Each registration, edit, issue or return closes the previous version and opens another. Read the Person column on the current row to find the holder. A return clears the holder. The app builds the two CSV reports and paired inspections from those versions. Keep the Inventory sheet headers and row order intact. Use Klikeraj to change the data. Equipment v1 backups migrate locally using the earliest recorded handoff, or import time if none exists. Link a fresh spreadsheet for legacy two-tab registers.

With the equipment view open, online and signed in, the app pushes pending changes shortly after each save, retries on reconnect and checks for remote changes. Owner and employee views check on clicks and input, with a five-second cooldown for routine interactions. Idle and hidden tabs do not poll. Returning to the tab triggers a check. Remote edits and access revocation may remain invisible until the next check. Close open dialogs to resume sync. Reloading or token expiry requires signing in again. The app checks the Drive version before each write. In one Sheets batch, the app replaces a named range called Klikeraj_Inventory_Head, closes previous intervals and writes new rows. Do not edit that range manually. Employee sessions retry independent changes and refresh after a conflicting handoff. This coordination only works between updated clients. Direct spreadsheet edits can bypass it. If both copies changed, export a full local backup before loading the remote register. Use Merge independent changes for edits on distinct tags.

Google Sheets → Migrate to another Drive prompts for the destination account and copies the local register into a new spreadsheet and private Drive photo folder. Load the latest register first, verify the current holder and download a backup. The app uploads the local JPEGs, rewrites every photo URL and switches connections only after the new sheet saves. The original remains intact. Other devices need the new URL and access to the destination account. A failed transfer can leave partial files in Drive. Sharing a sheet does not automatically grant access to photos. Ending the Google session clears the in-memory token. To revoke access use [Google account connections](https://myaccount.google.com/connections).

## Field work and recovery

Open `/inventory-tracker/` or `/hr/inventory-tracker/`. QR labels encode a public URL containing only the tag. A scan looks up the tag in the current register, so use globally unique tags if several sites share labels. Scanning opens a form and never submits a handoff. Use HTTPS or localhost for the camera, or enter the tag manually. Print labels and shift reports with the browser print dialog or choose Save as PDF. The shift report uses the device’s local calendar day. Check the site and worker before signing. A drawn signature is an optional acknowledgment, without identity verification.

The directory keeps saved names on this browser. Recorded worker names travel with handoffs. Edit a tool to change sites, log its latest service date and cost in euros, and set its next inspection reminder. History preserves previous entries. Each inspection supports six images and a signature. The register keeps ten local recovery points including referenced images. Restoring disconnects the linked sheet. Storage eviction or clearing site data also deletes recovery points. Export independent backups regularly.

Cloud sync adds new versions and closes superseded intervals. A legacy 14- or 20-column sheet is upgraded on its first updated save. On a conflict use Google Sheets → Merge independent changes. It checks the common history, downloads a backup and combines disjoint edits. If both copies changed the same tag, export the register, review the conflicting tags with the other operator, then explicitly load the authoritative sheet and re-enter corrections. Automatic merging cannot guarantee concurrent write isolation. Google may require an interactive sign-in after token expiry. Offline edits stay local until reconnected.

Before opening OAuth to external users, verify the production origin and production client ID, test with a Google test account and a second destination account, and review the published privacy and terms pages for your jurisdiction. Use the site’s privacy and terms URLs in Google Auth Platform. Never deploy a client secret.

## Audit and backups

Online handoffs record the signed-in Drive email or permission ID separately from the holder. Local offline records can lack an operator. Employee sessions clear after ten minutes of inactivity or 55 minutes in total. Personal data stays in browser storage after sign-out. Use separate device profiles.

Google Sheets → Daily Drive backups is optional. On the first successful idle sync each day this browser rotates three owner JSON files including photos in My Drive. Download and restore via Import & export. A closed browser cannot run a scheduled job. The app refuses to overwrite shared or trashed backup files. Check ownership from Share and save a backup before removing staff. Original images can still belong to their uploaders.

## Connection status and refresh

Last checked shows the latest successful version check or transfer. Refresh checks the linked spreadsheet and can also send pending local edits. Owners can work offline, while employees need a connection. Pressing an edit or handoff button starts a read-only version check. Clicking or using the keyboard waits for a current register before opening the form. If the selected tool changed, review the new state and choose the action again. The existing write-time checks remain in place.

## Testing the shared Drive file

`/inventory-tracker/?drivetest` tests a possible replacement for the shared Google Sheet on real Google Drive. It uses made-up items in its own files and offers to delete them at the end. The first part needs one login. The second part invites another Google account, which opens the test link, logs in and selects the shared files once. That selection needs `VITE_GOOGLE_PICKER_KEY`.

`/inventory-tracker/?sharedfile` offers the same file for real inventories: Share → Share through Google Drive, or Move to a shared file for a linked sheet. Remove coworkers' access before any move and invite them again afterwards. It stays hidden until the test above has passed with two real accounts.
