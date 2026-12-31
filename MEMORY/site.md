# Site, languages and publishing

Vite serves site at the domain root and Cloudflare Pages publishes build.

The [Vite config](../vite.config.ts) loads [sitemap routes](../public/sitemap.xml) through the [offline plugin](../scripts/offline.ts). The plugin generates the Croatian homepage from the English entry. Other localized HTML entries live under site/hr. Update [translations](../site/src/hr.json) for application text.

The [offline worker](../scripts/worker.ts) must load pages from the network first. Serving them from the cache first kept returning visitors on an old release.

Keep source paths distinct from public URLs. Check [IndexNow](../scripts/indexnow.mjs), [search validation](../scripts/check-search.mjs) and [Markdown generation](../scripts/markdown.mjs) after moving a route. Dry-run IndexNow without SUBMIT_INDEXNOW.
