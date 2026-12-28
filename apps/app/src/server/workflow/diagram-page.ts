import { resolveTheme } from '@visor/shared/appearance/themes';
import type { Appearance, PaletteKey } from '@visor/shared/appearance/themes';
import { INLINE_ARTIFACT, MERMAID_SCRIPT_PATH } from '@visor/shared/chats/artifacts';

const PADDING = 24;

const lookOf = (appearance: Appearance) => {
  const light = resolveTheme(appearance, 'light');
  const dark = resolveTheme(appearance, 'dark');
  const follows = light.scheme !== dark.scheme;

  return {
    schemes: follows ? 'light dark' : dark.scheme,
    color: (key: PaletteKey) => `light-dark(${light.palette[key]},${dark.palette[key]})`,
    dark: follows ? "matchMedia('(prefers-color-scheme: dark)').matches" : dark.scheme === 'dark',
  };
};

type DiagramLook = { appearance: Appearance; inline: boolean };

// oxlint-disable-next-line visor/comments -- Mermaid's own behavior on a failed run
// Mermaid empties the source while it draws, so a page whose Mermaid fails puts the source back
// in the theme's text with a line saying why, rather than leaving the browser's black on dark.
export const diagramPage = (title: string, source: string, { appearance, inline }: DiagramLook) => {
  const { schemes, color, dark } = lookOf(appearance);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Bun.escapeHTML(title)}</title>
<style>:root{color-scheme:${schemes}}body{box-sizing:border-box;margin:0;${inline ? '' : 'min-height:100vh;'}padding:${PADDING}px;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;background:${color('bg')};color:${color('text')};font-family:system-ui,sans-serif}.mermaid{margin:0;max-width:100%}.failed{place-content:center}.failed .mermaid,.problem{max-width:100%;overflow-wrap:anywhere}.failed .mermaid{white-space:pre-wrap;font:14px/1.5 ui-monospace,Menlo,monospace}.problem{margin:0 0 24px;color:${color('red')}}${inline ? `.mermaid svg{display:block;max-height:${INLINE_ARTIFACT.maxHeight - 2 * PADDING}px}` : ''}</style>
</head>
<body>
<pre class="mermaid">${Bun.escapeHTML(source)}</pre>
<script src="${MERMAID_SCRIPT_PATH}"></script>
<script>
const diagram = document.querySelector('.mermaid');
const source = diagram.textContent;
const fail = (reason) => {
  const problem = document.createElement('p');
  problem.className = 'problem';
  problem.textContent = "Visor couldn't draw this diagram: " + reason.split('\\n')[0].replace(/:$/, '.');
  diagram.textContent = source;
  document.body.classList.add('failed');
  diagram.before(problem);
};
const draw = () => {
  document.querySelector('.problem')?.remove();
  document.body.classList.remove('failed');
  diagram.removeAttribute('data-processed');
  diagram.textContent = source;
  if (typeof mermaid === 'undefined') return fail("Mermaid didn't load.");
  mermaid.initialize({ startOnLoad: false, theme: ${dark} ? 'dark' : 'default' });
  mermaid.run({ nodes: [diagram] }).catch((error) => fail(error?.message ?? String(error)));
};
draw();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
</script>
</body>
</html>`;
};
