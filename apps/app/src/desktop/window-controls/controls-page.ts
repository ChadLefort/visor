import { WINDOW_CONTROLS } from '../interactions';
import type { WindowControl } from './controls-host';

export type ControlsState = { maximized: boolean; active: boolean };

const SYMBOLS = {
  minimize: '<path d="M.5 5.5h9"/>',
  maximize: '<rect x=".5" y=".5" width="9" height="9" rx="1"/>',
  restore:
    '<rect x=".5" y="2.5" width="7" height="7" rx="1"/><path d="M2.5 2.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1"/>',
  close: '<path d="m.5.5 9 9m0-9-9 9"/>',
};

const symbol = (name: keyof typeof SYMBOLS) =>
  `<svg class="${name}" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">${SYMBOLS[name]}</svg>`;

const button = (control: WindowControl, label: string, symbols: string) =>
  `<button type="button" tabindex="-1" data-control="${control}" aria-label="${label}">${symbols}</button>`;

const MARKUP = [
  button('minimize', 'Minimize', symbol('minimize')),
  button('maximize', 'Maximize', symbol('maximize') + symbol('restore')),
  button('close', 'Close', symbol('close')),
].join('');

const tint = (percent: number) =>
  `color-mix(in srgb,var(--text,currentColor) ${percent}%,transparent)`;

const STYLE = `:host{all:initial;position:fixed;top:0;right:0;z-index:2147483647;display:flex;height:${WINDOW_CONTROLS.height}px;color:var(--text,CanvasText);app-region:no-drag;user-select:none}
button{all:unset;display:grid;place-items:center;width:${WINDOW_CONTROLS.width / 3}px;height:100%;cursor:default}
svg{fill:none;stroke:currentColor}
.restore,:host([data-maximized]) .maximize{display:none}
:host([data-maximized]) .restore{display:block}
:host([data-inactive]) svg{opacity:.5}
:host([data-pointed]) button:hover{background:${tint(9)}}
:host([data-pointed]) button:active{background:${tint(6)}}
:host([data-pointed]) button:hover svg{opacity:1}
:host([data-pointed]) [data-control=close]:hover{background:#c42b1c;color:#fff}
:host([data-pointed]) [data-control=close]:active{background:#c42b1ce6;color:#ffffffb3}`;

// oxlint-disable-next-line visor/comments -- an instance on an older Visor doesn't know this app draws its own buttons
/** Makes room in the top row of a page that hasn't made any itself, and lets that row drag the window. */
const ROOM = `:root:not([data-window-controls]) .topbar{padding-right:${WINDOW_CONTROLS.width + 20}px!important;app-region:drag;--electrobun-app-region:drag}
:root:not([data-window-controls]) .topbar :is(a,button,input,[tabindex]){app-region:no-drag;--electrobun-app-region:no-drag}`;

export const windowControlsPreload = (token: string) => `(() => {
  if (window !== window.top) return;
  const tell = window.__electrobunSendToHost;
  const send = control => tell({ token: ${JSON.stringify(token)}, control });
  const controls = document.createElement('visor-window-controls');
  const root = controls.attachShadow({ mode: 'closed' });
  const sheet = css => { const made = new CSSStyleSheet(); made.replaceSync(css); return made; };
  root.adoptedStyleSheets = [sheet(${JSON.stringify(STYLE)})];
  root.innerHTML = ${JSON.stringify(MARKUP)};
  controls.setAttribute('data-react-aria-top-layer', 'true');
  // Pressing a button leaves the keyboard where it was in the page.
  root.addEventListener('mousedown', event => event.preventDefault());
  // A page isn't told the pointer left when its window goes away under it, so :hover would stay.
  controls.addEventListener('pointermove', () => controls.toggleAttribute('data-pointed', true));
  controls.addEventListener('pointerleave', () => controls.toggleAttribute('data-pointed', false));
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-control]');
    if (!button || !event.isTrusted) return;
    controls.toggleAttribute('data-pointed', false);
    send(button.dataset.control);
  });
  window.addEventListener('keydown', event => {
    if (event.key !== 'F11' || event.repeat) return;
    event.preventDefault();
    send('fullscreen');
  });
  document.addEventListener('dblclick', event => {
    const region = event.target instanceof Element && getComputedStyle(event.target).getPropertyValue('--electrobun-app-region');
    if (region && region.trim() === 'drag') send('maximize');
  });
  Object.defineProperty(window, '__visorWindow', { value: ({ maximized, active }) => {
    controls.toggleAttribute('data-maximized', maximized);
    controls.toggleAttribute('data-inactive', !active);
    root.querySelector('[data-control="maximize"]').setAttribute('aria-label', maximized ? 'Restore' : 'Maximize');
  } });
  const place = () => { if (!controls.isConnected) document.documentElement.append(controls); };
  const start = () => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet(${JSON.stringify(ROOM)})];
    place();
    new MutationObserver(place).observe(document.documentElement, { childList: true });
    send('ready');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();`;

export const windowControlsDelivery = (state: ControlsState) =>
  `window.__visorWindow?.(${JSON.stringify(state)});`;
