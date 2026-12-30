# Klikeraj

A static React tally counter for [klikeraj.com](https://klikeraj.com/). No application server, account, or database is required.

## Development

Run `npm ci --legacy-peer-deps` with a writable npm cache, then `npm start`. Run `CI=true npm test -- --runInBand` for component and model tests. Node 24 was used for local validation.

## Static hosting

Run `npm run build` and serve the entire `build/` directory from the domain root over HTTPS. The build generates the offline worker after React emits its hashed assets. Test it with `python3 -m http.server 4141 --directory build --bind 127.0.0.1` and a fresh browser profile. Open the home page, increment a counter, wait for the worker to activate, switch the browser offline and reload. Close all existing app tabs to activate a waiting update. The three guides require a connection.

For Cloudflare Pages use the build command above and output directory `build`. Check the repository connection and production branch in Pages before merging. The sitemap and canonical tags assume https://klikeraj.com/. After publishing, submit https://klikeraj.com/sitemap.xml in Google Search Console and inspect the four URLs. Track impressions and clicks by page and query.

## Data

Browser localStorage holds one versioned workspace, including the latest 1,000 changes across boards. Undo retains up to 30 edits in memory for the current tab. Avoid concurrent edits across tabs. Scheduled resets use local midnight (Monday for weekly) and are applied when the app is open or next resumes. History statistics count additions only.

Use Export to download all boards as JSON before switching devices or clearing browser data. Import adds separate boards or replaces all data with confirmation. CSV, PNG and print capture the current board. Snapshot links include readable data in the URL fragment. Anyone with the link can see that snapshot. There is no live synchronization or revocation.
