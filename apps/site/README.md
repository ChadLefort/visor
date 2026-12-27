# Visor site

Marketing site and [user docs](#the-docs) ([visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/)) in one [Astro](https://astro.build) + [Starlight](https://starlight.astro.build) project.

```sh
bun run site:dev        # http://localhost:3180 with the docs at /docs, one dev server with live reload
bun run site:build      # apps/site/dist, docs and search index included, ready for any static host
bun run site:typecheck  # tsc 7.1 with Astro's content mapper, .astro files included
bun run site:deploy     # build, then deploy to Cloudflare
bun run --cwd apps/site screenshots   # retake the docs' screenshots from the demo
```

Root `build` excludes the site because Astro's native compiler requires an AVX-capable CPU.

The footer is static HTML with no client JavaScript, and the nav is static HTML with two islands, the pause button and the theme picker. The animated scenes and the tour are React islands hydrated with `client:visible` (the hero and the nav's controls use `client:painted` from `src/islands`, which waits until the page's text is on screen), compiled with `oxc-transform-react` instead of Babel.

The site imports One Dark tokens, fonts, buttons, and `MascotMark` from `@visor/ui`, the wordmark and dither drawing code from `@visor/brand`, and `@visor/shared` beneath them. `bun run brand:build` writes the video thumbnails to `src/media/thumbs/`, and the screenshot script also imports `@visor/frame-shared`. `tooling/lint/package-boundaries.ts` blocks imports from the app, editor, or CLIs.

Most scenes run on a pure timeline (`*-timeline.ts`), ticked only while centered in the viewport and frozen on a final frame under reduced motion. All but `panes-timeline.ts` are unit-tested without a browser. Where a scene has a `*-dots.ts`, it turns the timeline's state into dithered dots. Download buttons link the latest release's files, which the build looks up when `GITHUB_TOKEN` is set (linking the releases page offline) and the visitor's browser looks up again, so a new release needs no deploy. They auto-select the DMG, Windows zip, `.deb`, `.rpm` or Arch package in the browser. The hero's install tabs open on the visitor's system.

## For agents

`src/agents/llms.ts` builds `/llms.txt` (summary and docs index) and `/llms-full.txt` (root README sections with absolute links) directly from the root README and links both as `<link rel="alternate">` tags. The hero's "agent" install tab has a copyable prompt pointing to `/llms.txt`.

## Search and link previews

`src/seo/Share.astro` injects indexing rules, the 1200x630 share card (`public/share-card.png`, rebuilt by `bun run brand:build`), agent alternates, and schema.org JSON-LD (`SoftwareApplication` and `WebSite` on the landing page; `TechArticle` added by `src/docs/Head.astro` on docs pages). `src/pages/robots.txt.ts`, built from `SITE_ORIGIN`, allows search engines, agents, and model crawlers and points to Starlight's generated sitemap. `public/_headers` says the same as a `Content-Signal` header.

## Themes

The nav theme picker (`src/theme/`) offers all `BUILT_IN_THEMES` plus Auto, rendering via the app's `themeCss` and theme stylesheet. `src/theme/site-theme.ts` saves the selection, and `themeCache` from `@visor/ui` keeps its CSS, applied before first paint by `siteThemeScript`. The whole landing page follows the active theme, its app pictures too: `src/media/app/` holds every screen in every theme, and `src/pictures/` shows the one that matches. `src/media/recordings/` holds the panes and iPhone clips the same way. Every theme's clip has the same length and beats, so `src/recordings/` can switch theme and go on from the same second. The nav's pause button and the system's reduced motion both hold the page still.

## The docs

Starlight runs via `astro.config.ts` with pages under `src/content/docs/docs/` (published at `/docs/...`) and Pagefind search built into `dist/pagefind` for docs only.

- **Screenshots.** `screenshots/capture.ts` generates the docs' `src/assets/screenshots/` against `bun run dev:demo` in Playwright. The landing page's pictures come from the Mac and iPhone apps. Check new captures for private data before committing.
- **Clips.** `public/clips/` holds the docs' videos and their posters. They're filmed and cut outside this repo, in the demo's projects. They have no sound, so the text above each one says what happens in it.
- **Shared theme.** `src/theme/SiteThemePicker.astro` replaces Starlight's theme switch, sharing `src/theme/site-theme.ts` with the marketing site. `src/docs/ThemeProvider.astro` syncs `data-theme` before paint, and `src/docs/docs.css` maps Starlight styles to Visor tokens, Roboto, and JetBrains Mono.
- **Code highlighting.** `src/docs/code-themes.ts` binds each Visor theme to its Shiki theme from `src/docs/shiki-themes.ts` (Expressive Code adjusts low-contrast tokens for AA). Dev and build pass `--force` so Astro's content cache does not keep stale code stylesheet links.
- **Chrome.** `src/docs/SiteTitle.astro` renders `MascotMark` and the `@visor/brand` wordmark; `SocialIcons.astro` links to the site and GitHub.

Internal contributor docs live in [`docs/internal`](../../docs/internal/README.md).

## Typechecking

Because `astro check` does not support TypeScript 7, `site:typecheck` runs `tsc --runExternalCode` with `@astrojs/ts-content-mapper` configured in `tsconfig.json`.

## Cloudflare

The site deploys as a static-assets Cloudflare Worker (`visor-site` in `wrangler.jsonc`) serving `dist` with no Worker code. `public/_headers` caches hashed `/_astro/` assets for one year and revalidates HTML. `not_found_handling` serves `src/pages/404.astro` for all missing routes, with Starlight's 404 disabled.

Deploys run manually to conserve Actions minutes. Run `gh workflow run site.yml` and approve the run on GitHub, where the `site` environment holds it until the owner does. It deploys `main` with that environment's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Or sign in with `bunx wrangler@4.168.0 login` and run `bun run site:deploy`, which stops when neither `GITHUB_TOKEN` nor `gh` has a token. Scripts invoke pinned `bunx wrangler@4.168.0` with telemetry disabled so Wrangler is not a root dependency.

Configure the CI token with Cloudflare's [Workers roles](https://developers.cloudflare.com/workers/authorization/workers/):

1. Create `visor-site` once locally with `bunx wrangler@4.168.0 login` and `bun run site:deploy --domain visor.chadlefort.com`, which also connects the domain.
2. Grant the CI token **Workers > Editor** scoped to **Individual Workers > visor-site**.

The domain stays connected after that and isn't in `wrangler.jsonc`, because Wrangler saves a listed domain again on every deploy, and that needs **Zone > Workers Routes > Write** on `chadlefort.com`. Run `bun run --cwd apps/site preview` to test the Worker and headers locally.
