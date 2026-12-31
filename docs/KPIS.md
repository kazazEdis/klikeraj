# Project measurements

Run `npm run verify` followed by `npm run metrics` from the repository root. The baseline below used Node 24.22.3. Rebuild both revisions on the same runtime with the same lockfile and environment before comparing. The deployment runtime is pinned separately in [the Node version file](../.node-version).

| Metric | Baseline | Direction | Scope |
| --- | ---: | --- | --- |
| memoryIntegrity | 1 | Maintain | Exact generated index for four notes with valid local paths |
| initialGzipBytes | 77,646 | Reduce | Sum of separately gzipped script and module preload assets in built home HTML |
| bilingualPairs | 16 | Maintain or expand | English sitemap routes with a Croatian counterpart, subject to the SEO checks |

Loading Croatian text separately reduced initialGzipBytes from 77,642 to 62,206. Drag to reorder and unsaved-entry warnings brought it to 63,622. Both were measured on Node 22.24.0 with the same lockfile. Croatian pages preload that text as an extra 15.9 kB file, so their total is about the same as before. The offline worker still caches it for everyone.

Use `node scripts/metrics.mjs initialGzipBytes` for one scalar. The other metric names work the same way. Malformed notes or missing inputs fail the command. The indexed note count is diagnostic only.

These checks cannot establish factual accuracy, translation quality, browser latency or real network transfer size. The byte count excludes dynamic imports, unlisted transitive modules and non-JavaScript assets. Avoid moving necessary work out of the measured set to improve a score.

Each change must preserve all existing routes, tests, build, search checks and memory integrity. Test fixes to the measurements separately. Keep the evaluator fixed during comparisons.
