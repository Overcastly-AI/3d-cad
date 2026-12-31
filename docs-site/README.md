# The documentation site

A [VitePress](https://vitepress.dev) site for people who use Loft. Nothing
publishes it yet.

```bash
pnpm --filter @loft/docs-site dev     # write, with live reload
pnpm --filter @loft/docs-site build   # fails on a dead link
```

- **Each fact lives in one place.** A page includes a marked region of
  `README.md` or `docs/*.md` where one exists
  (`<!-- #region name -->` there, `<!--@include: ... -->` here).
  `.vitepress/links.ts` points the links in it at this site or at GitHub. When
  you add a page that shows a document, add it to `PAGES` there.
- **The shortcut tables** come from the app's own registry when the site is built.
- **Try every step in the running app**, and take the pictures from it at
  `deviceScaleFactor` 2. Save them in `pictures/` as WebP, 1800 pixels wide.
- **Colors and fonts** come from `packages/design`.
- **To publish**, build with `DOCS_SITE_URL` set to the site's full address,
  which the sitemap and the social preview need, and serve
  `.vitepress/dist`. The default is the GitHub Pages address of this repository.
