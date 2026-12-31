# Working on Klikeraj

Start with [MEMORY.md](MEMORY.md). Read the relevant notes and check the current implementation before changing behavior. Treat the [hosting decision](docs/decisions/0001-free-frontend-only.md) as a product constraint.

## Boundaries

- Keep every feature free for individuals and organizations. Deploy static files only. Keep personal use local and optional external storage under user control.
- Preserve existing records, IDs, exports, QR codes, invitations and localized routes. Cover storage format changes with compatibility tests.
- Never put credentials, user data or private attachments in fixtures, logs, project memory or public build output. Use synthetic data. Browser-visible Vite variables cannot hold secrets.
- Keep English and Croatian in sync. Check small screens and keyboard use for UI changes.

## Working tree

Run npm commands from the repository root with the Node version in `.node-version`. Install with `npm ci`. Start with `npm start`. Vite serves `site/` at the domain root. Keep public assets in `public/` and build tools in `scripts/`. Never edit generated `build/`.

Place Vitest tests beside the code they exercise. Run `npm run verify` before shipping. It checks memory, tests, type checking, production output and SEO. For changes to deployment or routing, also verify the affected paths in dev and preview. Verify a deployment separately before reporting it live.

## Maintaining context

Add durable facts to a relevant `MEMORY/` note. Use lowercase kebab-case Markdown paths, a unique H1, a blank line and a plain one-line summary. Link to evidence using relative Markdown links. Run `npm run memory:index` and commit the regenerated index with the notes. Record architectural decisions under `docs/decisions/`. Keep temporary plans and raw session transcripts out of memory.

For explicit RSI work, follow the [project RSI skill](.agents/skills/rsi/SKILL.md). Its proposal is inactive. Ordinary development uses the checks above.

## Merging

The [merge policy](.claude/rsi/merge-policy.json) on main lets agents merge pull requests, including app code. The agent that tests a pull request merges it once every required check and a fresh independent review pass on the exact current head, using the existing GitHub account. Follow the [merge steps](.agents/skills/rsi/SKILL.md#merge-a-routine-pull-request). Do not wait for a routine owner confirmation. Recheck the base, head, scope, checks and unresolved change requests. Never merge protected paths, RSI target paths or anything the review leaves to the owner. If tests fail, fix and run them again.
