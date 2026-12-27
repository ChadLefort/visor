import { WINDOW_CONTROLS } from '../interactions';
import type { WindowControl } from './controls-host';
import { WindowEdgeSchema } from './window-drag';

export type ControlsState = { maximized: boolean; fills: boolean; active: boolean };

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

const EDGES = WindowEdgeSchema.options.map((edge) => `<i data-edge="${edge}"></i>`).join('');

const tint = (percent: number) =>
  `color-mix(in srgb,var(--text,currentColor) ${percent}%,transparent)`;

const EDGE_PX = 4;
const CORNER_PX = 10;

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
:host([data-pointed]) [data-control=close]:active{background:#c42b1ce6;color:#ffffffb3}
i{position:fixed;touch-action:none}
:host([data-fills]) i{display:none}
[data-edge=n],[data-edge=s]{left:0;right:0;height:${EDGE_PX}px;cursor:ns-resize}
[data-edge=e],[data-edge=w]{top:0;bottom:0;width:${EDGE_PX}px;cursor:ew-resize}
[data-edge*=n]{top:0}
[data-edge*=e]{right:0}
[data-edge*=s]{bottom:0}
[data-edge*=w]{left:0}
[data-edge=ne],[data-edge=se],[data-edge=sw],[data-edge=nw]{z-index:1;width:${CORNER_PX}px;height:${CORNER_PX}px;cursor:nesw-resize}
[data-edge=nw],[data-edge=se]{cursor:nwse-resize}`;

// oxlint-disable-next-line visor/comments -- an instance on an older Visor doesn't know this app draws its own buttons
/** Makes room in the top row of a page that hasn't made any itself, and lets that row drag the window. */
const ROOM = `:root:not([data-window-controls]) .topbar{padding-right:${WINDOW_CONTROLS.width + 20}px!important;app-region:drag;--electrobun-app-region:drag}
:root:not([data-window-controls]) .topbar :is(a,button,input,[tabindex]){app-region:no-drag;--electrobun-app-region:no-drag}`;

const DRAG_STARTS_PX = 4;

const DRAGS = `
  const drag = edge => tell({ token, drag: edge });
  let pressed;
  root.addEventListener('mousedown', event => {
    const { edge } = event.target.dataset;
    if (edge && event.button === 0) drag(edge);
  });
  window.addEventListener('mousedown', event => {
    pressed = event.button === 0 && dragsWindow(event) ? event : undefined;
    // The row would select its text under a window that lags behind the pointer.
    if (pressed) event.preventDefault();
  });
  // A click or double-click never moves the window, so a move waits for the pointer to go somewhere.
  window.addEventListener('mousemove', event => {
    if (!pressed || Math.hypot(event.x - pressed.x, event.y - pressed.y) < ${DRAG_STARTS_PX}) return;
    pressed = undefined;
    drag('move');
  });
  window.addEventListener('mouseup', () => { pressed = undefined; });
`;

type ControlsPreload = { token: string; drags?: boolean };

export const windowControlsPreload = ({ token, drags }: ControlsPreload) => `(() => {
  if (window !== window.top) return;
  const tell = window.__electrobunSendToHost;
  const token = ${JSON.stringify(token)};
  const send = control => tell({ token, control });
  const dragsWindow = event => event.target instanceof Element &&
    getComputedStyle(event.target).getPropertyValue('--electrobun-app-region').trim() === 'drag';
  const controls = document.createElement('visor-window-controls');
  const root = controls.attachShadow({ mode: 'closed' });
  const sheet = css => { const made = new CSSStyleSheet(); made.replaceSync(css); return made; };
  root.adoptedStyleSheets = [sheet(${JSON.stringify(STYLE)})];
  root.innerHTML = ${JSON.stringify(drags ? MARKUP + EDGES : MARKUP)};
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
    if (dragsWindow(event)) send('maximize');
  });${drags ? DRAGS : ''}
  Object.defineProperty(window, '__visorWindow', { value: ({ maximized, fills, active }) => {
    controls.toggleAttribute('data-maximized', maximized);
    controls.toggleAttribute('data-fills', fills);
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
