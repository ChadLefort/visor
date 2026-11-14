import { SENTINEL_VIEW_BOX } from '../sentinel';
import { sentinelPaths } from '../svg';
import { WORDMARK } from '../wordmark';

const SWATCHES = ['accent', 'blue', 'purple', 'green', 'yellow', 'orange', 'red', 'muted'];

const STYLE = `    <style>
      html,
      body {
        margin: 0;
        height: 100%;
        padding: 0;
      }
      body {
        background: var(--bg);
        color: var(--text);
        font-family: var(--font-mono);
        overflow: hidden;
      }
      .cover {
        position: relative;
        width: 960px;
        height: 288px;
        overflow: hidden;
      }
      .sentinel {
        position: absolute;
        top: 80px;
        left: 88px;
        display: block;
        width: 128px;
        height: 128px;
        image-rendering: pixelated;
        filter: drop-shadow(0 0 16px color-mix(in srgb, var(--accent) 22%, transparent))
          drop-shadow(0 0 4px color-mix(in srgb, var(--accent) 14%, transparent));
      }
      .words {
        position: absolute;
        top: 48px;
        left: 280px;
      }
      .name {
        margin: 0;
        font-size: 74px;
        line-height: 1;
        font-weight: 100;
        letter-spacing: ${WORDMARK.tracking};
        color: var(--text);
      }
      .tag {
        margin: var(--space-4) 0 0;
        font-size: 22px;
        line-height: 1.3;
        font-weight: 200;
        color: var(--muted);
      }
      .cursor {
        display: inline-block;
        width: 0.55em;
        height: 0.95em;
        margin-left: 0.08em;
        vertical-align: -0.1em;
        background: var(--accent);
      }
      .swatches {
        display: flex;
        gap: var(--space-4);
        margin: var(--space-6) 0 0;
        padding: 0;
        list-style: none;
      }
      .swatches li {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
        min-width: 44px;
        font-size: 11px;
        line-height: 14px;
        font-weight: 500;
        color: var(--text);
      }
      .swatches li::before {
        content: '';
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--swatch);
      }
    </style>
`;

/**
 * `@visor/design-system`'s cover, for its artifact: the README banner's layout at 960 by 288 in the
 * artifact's own tokens, so it follows the theme the artifact shows, with the core colours where the
 * stages are.
 */
export const coverHtml = () => `<!-- @dsCard height=288 -->
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Visor Design System</title>
    <!-- Written by bun run brand:build from packages/brand/src/templates/cover.ts. -->
${STYLE}  </head>
  <body>
    <div class="cover">
      <svg class="sentinel" viewBox="${SENTINEL_VIEW_BOX}" width="128" height="128" shape-rendering="crispEdges" aria-hidden="true">${sentinelPaths('var(--accent)', 'color-mix(in srgb, var(--accent) 50%, black)')}</svg>
      <div class="words">
        <h1 class="name">${WORDMARK.text}</h1>
        <p class="tag">design system<span class="cursor" aria-hidden="true"></span></p>
        <ul class="swatches">
${SWATCHES.map((name) => `          <li style="--swatch: var(--${name})">${name}</li>`).join('\n')}
        </ul>
      </div>
    </div>
  </body>
</html>
`;
