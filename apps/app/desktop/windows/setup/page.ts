import { autoTheme, readablePalette } from '@visor/shared/appearance/themes';

import { WINDOW_CONTROLS } from '~/desktop/interactions';
import type { LaunchColors } from '~/desktop/launch-colors-schema';
import { splashStyle } from '~/desktop/launch-page';

const { bg, panel, border, borderSubtle, text, muted, dim, accent, green, yellow, red, string } =
  readablePalette(autoTheme('dark'));

const tint = (percent: number) => `color-mix(in srgb, ${accent} ${percent}%, transparent)`;

const base = `:root{--text:${text}}
*{box-sizing:border-box}
html{height:100%;color-scheme:dark}
body{margin:0;min-height:100%;display:grid;font:16px/1.55 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:${text}}
h1,p,ol,pre{margin:0}
h1:focus{outline:none}
:focus-visible{outline:2px solid ${accent};outline-offset:2px}
.hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#drag{position:fixed;inset:0 0 auto;z-index:1;height:${WINDOW_CONTROLS.height}px;app-region:drag}
#screen{display:grid;place-items:center;padding:${WINDOW_CONTROLS.height}px 24px 40px}
#screen:has(.opening){padding:0}
#screen:has(.card),#drag:has(+ #screen .card){background:${bg}}`;

const card = `.card{width:100%;max-width:720px;overflow:hidden;border:1px solid ${border};border-radius:24px;background:${panel}}
.body{display:grid;gap:20px;padding:40px 48px 28px}
header{display:grid;gap:8px}
.mascot{display:block;width:48px;height:48px;margin-bottom:8px}
h1{font-size:32px;line-height:1.15;letter-spacing:-.01em;font-weight:700;overflow-wrap:anywhere}
header p,.muted{color:${muted}}
header p{text-wrap:pretty}
.note{font-size:14px;color:${dim}}
pre{max-height:96px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-family:"Cascadia Mono",Consolas,monospace}
code{padding:2px 6px;border-radius:4px;background:${bg};color:${string};font:14px "Cascadia Mono",Consolas,monospace}
.error{color:${red}}
.warning{color:${yellow}}
footer{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:16px 48px;border-top:1px solid ${borderSubtle}}
.gap{flex:1}`;

const buttons = `button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border:1px solid transparent;border-radius:8px;font:inherit;font-size:14px;font-weight:500;line-height:1.2;white-space:nowrap;color:${text};background:none;cursor:pointer}
button:disabled{cursor:default;opacity:.65}
.primary{background:${accent};color:${bg};font-weight:600}
.primary:not(:disabled):hover{background:color-mix(in srgb,${accent} 90%,${text})}
.plain{border-color:${border};background:${panel}}
.plain:not(:disabled):hover,.quiet:not(:disabled):hover{background:color-mix(in srgb,${text} 6%,transparent)}
.quiet{color:${muted}}
footer>.quiet:first-child{margin-left:-16px}`;

const lists = `.rows,.fields{display:grid;gap:8px}
.numbered{display:grid;gap:12px;padding:0;list-style:none;counter-reset:step}
.numbered li{display:grid;grid-template-columns:24px 1fr;gap:12px;align-items:center;counter-increment:step}
.numbered li::before{content:counter(step);display:grid;place-items:center;height:24px;border-radius:50%;background:${tint(10)};color:${accent};font-size:13px;font-weight:600}
.row{display:grid;grid-template-columns:20px 1fr auto;gap:12px;align-items:center;padding:12px 16px;border:1px solid ${border};border-radius:12px}
.mark{display:grid;place-items:center;color:${green}}
.words{display:grid;min-width:0;overflow-wrap:anywhere}
.words strong{font-weight:600}
.words small{font-size:14px;color:${muted}}
.words small .warning{color:${yellow}}
.now{border-color:${tint(35)};background:${tint(4)}}
.todo{color:${dim}}
#progress{color:${muted};font-size:14px;font-variant-numeric:tabular-nums}
[role=radiogroup] .row{min-height:60px;padding:10px 16px}
label.row{cursor:pointer}
label.row:has(:checked){border-color:${tint(35)};background:${tint(10)}}
label.row:has(:focus-visible){outline:2px solid ${accent};outline-offset:2px}
input[type=radio],.ring{width:18px;height:18px;margin:0}
input[type=radio]{outline:none;cursor:pointer;accent-color:${accent}}
.ring{border:2px solid color-mix(in srgb,${border},${text} 10%);border-radius:50%}
.field{display:grid;gap:4px;font-size:14px;font-weight:500}
.field input{min-height:44px;padding:0 12px;border:1px solid ${border};border-radius:8px;background:${bg};color:${text};font:inherit;font-size:16px;font-weight:400}
.field input[aria-invalid]{border-color:${red}}`;

const motion = `.spinner{display:grid;place-items:center;color:${accent}}
.primary .spinner,.plain .spinner{color:inherit}
.spinner svg{stroke-width:2.5}
@media (prefers-reduced-motion:no-preference){.spinner svg{animation:spin 2s ease-in-out infinite}}
@keyframes spin{50%,to{rotate:1turn}}
.opening{display:grid;place-items:center;width:100%;height:100vh;overflow:hidden}
@media (max-height:560px){#screen{padding-bottom:24px}}
@media (max-width:560px){.body{padding:28px 24px 20px}footer{padding:12px 24px}.row{grid-template-columns:20px 1fr}.row>:nth-child(3){grid-column:2;justify-self:start}}`;

const opening = ({ text }: Pick<LaunchColors, 'text'>) => `:root:has(.opening){--text:${text}}`;

export const setupPage = (colors: Pick<LaunchColors, 'background' | 'text'>) =>
  `<!doctype html><html lang="en" style="background:${colors.background}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'"><title>Visor</title><style>${[base, card, buttons, lists, motion, splashStyle, opening(colors)].join('\n')}</style></head><body><div id="drag"></div><div id="screen"></div><div id="status" class="hidden" role="status"></div></body></html>`;
