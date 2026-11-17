# Visor site

Visor's marketing page and its user docs, one [Astro](https://astro.build) project. The page: the Sentinel, the software factory, Needs you, linked machines, splitting work across machines with a council's review, the app's features in screenshots, themes, the tour and the download. The [docs](#the-docs), published at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/), are [Starlight](https://starlight.astro.build).

```sh
bun run site:dev        # http://localhost:3180 with the docs at /docs, one dev server with live reload
bun run site:build      # apps/site/dist, docs and search index included, ready for any static host
bun run site:typecheck  # tsc 7.1 with Astro's content mapper, .astro files included
bun run site:deploy     # build, then deploy to Cloudflare
bun run --cwd apps/site screenshots   # retake the docs' screenshots from the demo
```

Astro's native compiler needs a CPU with AVX, so the root `build` leaves the site out.

The page is static HTML. The nav, tour, install and footer are Astro components with no JavaScript; the animated scenes are React islands that hydrate as they scroll into view (`client:visible`), the hero at once (`client:load`). The React Compiler runs through `oxc-transform-react`, as in the app, with no Babel.

It builds on the design system: `@visor/ui` for the One Dark tokens, fonts, buttons and `SentinelMark`, `@visor/brand` for the tagline and the two video thumbnails, and `@visor/shared` beneath them. `tooling/package-boundaries.ts` keeps its `.ts`, `.tsx` and `.astro` files off the app, the editor and the CLIs.

Each scene's animation is a pure timeline (`factory-timeline.ts`, `needs-timeline.ts`, `machines-timeline.ts`, `split-timeline.ts`, `sentinel-look.ts`) that a clock drives only while the scene is in the middle of the screen, so one thing moves at a time and the timelines are tested without a browser. With reduced motion, each scene holds a finished moment.

`src/media` holds web encodes of frames from the tour's recordings; Astro hashes them. The two videos' thumbnails are brand assets, imported from `@visor/brand`. The download buttons link the latest release's files: the build looks them up with `GITHUB_TOKEN`, which the deploy workflow provides, and without it links the release page instead, so tests and offline builds make no network calls. In the browser, the hero's button picks the visitor's system: the DMG on a Mac, the `.deb` on Linux unless the browser names Fedora or Arch. Install steps live in the [docs](#the-docs), and the site links to them so they never drift.

## For agents

`/llms.txt` is the agent reading list (llmstxt.org): a summary and links, the docs list taken from the root README. `/llms-full.txt` carries the README's Install, Run from a checkout, How it works and Docs sections in one file, with relative links made absolute. Both are built from the README (`src/agents/llms.ts`), so they never drift, and the page's head links them as alternates. The page's "Give this to your agent" section offers a one-line prompt, with the design system's copy button, that points an agent at `/llms.txt`.

## Search and link previews

`src/seo/` holds what search engines and link previews read. `Share.astro` goes in every page's head: how to index the page, the share card (`public/share-card.png`, 1200 by 630, drawn by `@visor/brand` and rebuilt with `bun run brand:build`), the agent pages as alternates and the page's schema.org data. The landing page describes Visor as a `SoftwareApplication` and the site as a `WebSite`; each docs page is a `TechArticle`, added in `src/docs/Head.astro` after the title, description and canonical address Starlight writes. `public/robots.txt` welcomes search engines, agents looking something up and crawlers gathering pages for models, so assistants can know what Visor is, and names the sitemap, which Starlight's sitemap integration builds. `public/_headers` says the same with `Content-Signal`.

## Themes

The picker in the nav (`src/theme/`), the same one the docs' header shows, offers every theme Visor ships (`BUILT_IN_THEMES`) and Auto, which follows the system's light or dark mode, and draws the page in it through the app's own `themeCss` and theme sheet, so readable text, color scheme and shadows match the app. The choice lives in `@visor/ui/themes/site-theme`, shared with the [docs](#the-docs), and the draw goes into the app's theme cache (`THEME_CACHE`); `siteThemeScript` in the page's head draws it before the page paints on the next visit, Auto from the system's mode. The page's deeper bands and dot grid follow the theme; the app screenshots stay in One Dark.

## The docs

Starlight is an integration in `astro.config.ts`, beside the page. It serves its content collection from the site's root, so the pages live in `src/content/docs/docs/`, one folder per sidebar group, and come out at `/docs/...`; the sidebar is in `astro.config.ts`. Agents can read the pages there too. Search is Starlight's Pagefind, built into `dist/pagefind`, and it indexes only the docs.

- Screenshots live in `src/assets/screenshots/`. `screenshots/capture.ts` drives the demo (`bun run dev:demo`, at its fixed time and with its fixture data) in Playwright at a fixed viewport and theme, and writes optimised images, so they can be taken again when the UI changes. The terminal UI's picture has no demo behind it: `screenshots/terminal.ts` draws the Home the CLI's fixture driver renders from made-up data, in the app's terminal font. Check new ones for private data before committing.
- The theme is Visor's, any of the app's themes or Auto, picked in the header with the page's own picker: `src/theme/SiteThemePicker.astro` stands in for Starlight's light and dark switch, as it sits in the page's nav. The choice is shared (`@visor/ui/themes/site-theme`), so a theme picked on either shows on both, and the head script (`src/docs/ThemeProvider.astro`) paints it before the page does and keeps Starlight's `data-theme` light or dark in step. `src/docs/docs.css` maps Starlight's colors onto Visor's tokens, with Roboto for text and JetBrains Mono for code and headings, and loads the app's control styles under Starlight's cascade layers for the picker.
- Code blocks highlight with the Shiki theme the app's code view uses for each Visor theme (`@visor/ui/themes/shiki-themes`), on the theme's panel, with frames drawn in its tokens (`src/docs/code-themes.ts`). Expressive Code nudges a token that reads under AA on its panel, so a few colors are a shade off the app's. The build and the dev server run with `--force`: Astro's content cache keeps each page's rendered HTML, with the link to the code stylesheet, and the stylesheet's name changes with the code themes, so a cached page would otherwise link one that no longer exists and its code would show unstyled.
- `src/docs/SiteTitle.astro` draws the Sentinel from `@visor/ui/SentinelMark` and the wordmark from `@visor/brand`, as the page's nav does. `SocialIcons.astro` links back to the page and GitHub.

Contributor docs, which aren't published, are in [`docs/internal`](../../docs/internal/README.md).

## Typechecking

`astro check` doesn't support TypeScript 7, which the repo uses. The site's `typecheck` runs `tsc --runExternalCode` with `@astrojs/ts-content-mapper`, Astro's mapper for TypeScript 7.1+, registered in `tsconfig.json`.

## Cloudflare

The site deploys as a Worker with static assets, Cloudflare's way to host a static site now that Pages is part of Workers. `wrangler.jsonc` names it `visor-site` and serves `dist`, docs included, with no code of its own. `public/_headers` ships with the build: Astro names built scripts, styles, fonts and images by content hash under `/_astro/`, so they cache for a year, and the page revalidates. An address with no page gets `src/pages/404.astro`, the Sentinel watching the pointer as on the home page: `wrangler.jsonc` turns that on with `not_found_handling`, and Starlight's own 404 page is off so the docs share it. There's no page for other errors: a static Worker only answers for missing pages, and replacing Cloudflare's own error pages needs a paid plan.

Deploys are by hand, to save Actions minutes. From a Mac signed in with `bunx wrangler@4.159.0 login`, run `GITHUB_TOKEN=$(gh auth token) bun run site:deploy`; the token lets the build link the latest release's files. Or run the Site workflow (`.github/workflows/site.yml`) from the Actions tab, which deploys `main` with two repository secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Deploy again after the site changes or a release is published.

The token uses Cloudflare's [Workers roles](https://developers.cloudflare.com/workers/authorization/workers/), not the legacy Workers Scripts permission. Editor can deploy a Worker but not create one, and per-Worker roles only cover Workers that exist, so:

1. Create the Worker once from a machine signed in with `bunx wrangler@4.159.0 login`: `bun run site:deploy`.
2. Give the CI token **Workers → Editor**, scoped to **Individual Workers → visor-site**.

Adding a custom domain or route also needs **Zone → Workers Routes → Write** on that zone for the deploy that sets it up; later deploys need only Editor. Wrangler isn't a dependency: the deploy and the scripts run a pinned `bunx wrangler@4.159.0`, with its telemetry off, so a root install doesn't pull it in.

`bun run --cwd apps/site preview` builds and serves the Worker locally, headers included.
