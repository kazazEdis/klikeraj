# Klikeraj

[Klikeraj](https://klikeraj.com/) is a free browser app for counters and ledgers. Every feature is free for individuals and organizations. Klikeraj hosts only the static frontend. Users keep their records on their devices or in storage they control.

See the [accepted decision on pricing, hosting and data ownership](docs/decisions/0001-free-frontend-only.md).

## Repository map

| Path | Contents |
| --- | --- |
| [site/](site/) | HTML routes, Croatian pages and the [React app](site/src/) |
| [public/](public/) | Static assets, redirects, headers and sitemap |
| [scripts/](scripts/) | Build, publishing, memory and verification tools |
| [docs/](docs/) | Guides, architecture decisions and [metrics](docs/KPIS.md) |
| [AGENTS.md](AGENTS.md) · [MEMORY.md](MEMORY.md) | Contributor instructions and indexed project knowledge |

Run `npm run verify` from the repository root. After editing [memory notes](MEMORY/), run `npm run memory:index` to refresh the index.

## Development

Use Node 22.23.4 from `.node-version` with npm 10.9.9. Run `npm ci` with a writable npm cache, then `npm start`. Vite runs on port 3000. Use `npm test` for Vitest, `npm run typecheck` for strict TypeScript 7 checks of the React app, tests, service worker and Vite configuration, and `npm run preview` to serve the production build.

GitHub Actions runs `npm run verify` on every pull request and on pushes to `main`. Cloudflare Pages builds separately and does not wait for that result.

## Static hosting

Run `npm run build` and serve the entire `build/` directory from the domain root over HTTPS. The build generates the offline worker after Vite emits its hashed assets. Test it with `python3 -m http.server 4141 --directory build --bind 127.0.0.1` and a fresh browser profile. Open the home page, increment a counter, wait for the worker to activate, switch the browser offline and reload. Online visits load the published page. The saved copy is used offline or when the network takes over three seconds. A new worker activates at once and keeps the previous version's files for tabs that are still open. The worker caches both language entry points, the self-hosted Inter fonts and all 14 static guides.

For [Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/build-image/), use build system v3, the repository root, automatic dependency installation, build command `npm run build` and output directory `build`. Pages reads `.node-version` at the root. Check for a conflicting `NODE_VERSION` override in both production and preview settings. Leave `SKIP_DEPENDENCY_INSTALL` unset. Check the repository connection and production branch in Pages before merging.

The sitemap and canonical tags assume https://klikeraj.com/. After publishing, check the previously submitted sitemap at https://klikeraj.com/sitemap.xml in Google Search Console. It contains 26 URLs, thirteen per language. Track impressions and clicks by page and query.

## Modes and localization

Use the mode selector to open a board for Classic, Focus, Workout, Scoreboard, Habit, Inventory or Countdown. Opening a mode for the first time creates its board. Use the board title to add more boards with the same template. Existing boards without a mode open in Classic.

Workout stores finished sets with timestamps for each counter. The default rest is 60 seconds. Set it to zero to skip it. The Logbook exports finished sets and the current set separately. The Habit board resets at local midnight and records the dates on which a goal was reached. Inventory combines regular steps with larger batches. Countdown restores the configured start value on reset.

For English and Croatian text use the locale context and `site/src/hr.json`. New workspaces translate preset labels. Existing labels and user-entered names remain as saved. The first visit uses Croatian for a Croatian browser and English otherwise. The language switch remembers the choice, and `/hr/` explicitly selects Croatian. The header toggles the theme and Settings restores the system preference.

## Data

For counter boards, browser localStorage holds one versioned workspace, including the latest 1,000 changes across boards. Undo retains up to 30 edits in memory for the current tab. Open tabs pick up each other's saved changes, and each tab stays on its own board. A change from another tab clears the undo steps. Scheduled resets use local midnight (Monday for weekly) and are applied when the app is open or next resumes. History statistics count additions only.

Use Export to download all boards as JSON before switching devices or clearing browser data. Import adds separate boards or replaces all data with confirmation. CSV, PNG and print capture the current board. Snapshot links include readable data in the URL fragment. Anyone with the link can see that snapshot. Snapshot links do not sync or expire.

## Inventory

See the [inventory guide](docs/inventory.md) for setup, sharing, sync, backups and recovery.

## Search verification

Run npm run build and npm run check:seo. The second command checks the generated pages, sitemap, linked languages, unique titles and descriptions, structured data and internal navigation. In production, verify crawler access at the CDN and track the Klikeraj query in Search Console. Search engines choose rankings and citations independently.

## Markdown for public pages

The production build generates a linked `index.md` for every sitemap page using only the static HTML. Cloudflare Pages serves these as Markdown with canonical links to HTML and a noindex header to avoid duplicate search results. The Markdown generator does not run React or read browser storage, Google data or invitation links.

[Cloudflare Markdown for Agents](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/) is an optional additional feature for eligible zones. Under Agent Readiness → Markdown for Agents, review the default Content-Signal policy before enabling Serve Markdown to AI agents. Test the deployed zone using `curl -i -H 'Accept: text/markdown' https://klikeraj.com/guides/` and check for a Markdown content type and Vary on Accept. Direct Markdown files work independently of this setting.

## Reordering

With a mouse, drag any part of a counter, ledger or board except the plus and minus buttons. On a touch screen, drag a counter by its icon and other rows by their dotted handle. Ledger fields and workflow steps always use the handle. The arrow keys move the focused handle. Entries stay in date order. The order of the ledger list is a preference of this browser and is not part of a backup.

## Logging in with Google Drive

**Log in** in the header connects the user's own Google Drive. Klikeraj has no accounts or database of its own. Custom ledgers and inventories, with their history and photos, are copied to a Klikeraj folder there and combined across devices. An inventory linked to a Google Sheet stays there for work with coworkers and uses the same login. Counters and signed loans are not included. An address with `?drive`, for example `/ledgers/?drive`, opens the login. The button then stays in that browser. It uses the same `VITE_GOOGLE_CLIENT_ID` as the [inventory](docs/inventory.md). See the [decision](docs/decisions/0002-sync-through-the-users-google-drive.md).

The user logs in again after a reload or about an hour. Changes made meanwhile stay in the browser. When two devices changed the same entry, the ledger shows both versions and asks which one to keep. Logging out can also remove the synced ledgers from a shared computer.

## Ledgers

Open `/ledgers/` or `/hr/ledgers/`. Custom ledgers store a user-defined schema and entries locally in IndexedDB. Stable field IDs preserve entries through renaming and reordering. Changes from a stale tab are rejected. Each entry shows as one row, and one tap moves it to its next status. A status that needs notes, a photo or approval opens the form instead. Spreadsheet copy and CSV include only filtered entries. These exports do not restore the schema. Use **Download full backup** at the bottom of the ledger for that.

Items open the inventory tracker with optional Google sync. Columns X–Z hold category, registration photo link and asset details. Back up older sheets before editing. Currency and other loan ledgers exchange signed files manually between two browser profiles. Compare device codes with the other party independently. Signatures show key continuity only. There is no payment processing, automatic message delivery or central conflict resolution. Clearing site data removes the local signing key.

### Editable workflows

New ledger proposes templates for common uses, including lending, money, shared expenses, carpool, work hours, maintenance and vehicles. They are options in the Ledger type menu. A ledger made from a template is ready for entries, and Blank ledger is the last option. Add templates in `site/src/loans/workflow.ts`. Never rename an existing template key, because saved ledgers store it. Edit fields also configures the workflow. **Backup, rename or delete** is at the bottom of each ledger. Deleting one with entries downloads a full backup first. The first status is the start. Allowed next steps may branch or loop. Required evidence and local manager approval apply on each save at that status. The manager password is a convenience for shared devices. Browser storage access bypasses it. Use the dedicated Inventory tracker for Drive permissions and team sync, or Currency and Other loans for signed bilateral exchanges.

Local entries keep previous versions with UTC validity intervals. Older records have an unknown start until edited. Archiving retains history. CSV exports omit image contents and do not restore the ledger. **Download full backup** saves one readable JSON file with fields, steps, entries, history, photos and the salted manager password hash. **Restore a ledger backup** under **New ledger** adds it as a separate ledger. Signed exchanges have no such backup, because their signing key cannot leave the browser profile. New photos are stored as JPEG with a maximum edge of 1600 pixels and count toward the browser quota. Back up before clearing site data.
