/** A local web server the start page offers, with the ticket it belongs to when Visor started it. */
export type StartServer = {
  url: string;
  port: number;
  title: string;
  owner?: string;
  icon?: string;
};

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// The app's palette, which the page takes from the theme the owner has on.
const COLORS = [
  'bg-solid',
  'panel-solid',
  'panel-dark-solid',
  'border-subtle',
  'text',
  'muted',
  'dim',
  'teal',
] as const;

// Only plain color values reach the page's style sheet.
const COLOR = /^[#\w\s(),.%-]+$/;

/** The theme's colors for the start page, read from the app's own computed style. */
export const startTheme = (
  style: Pick<CSSStyleDeclaration, 'getPropertyValue' | 'colorScheme'>,
) => {
  const colors = COLORS.flatMap((name) => {
    const value = style.getPropertyValue(`--${name}`).trim();

    return COLOR.test(value) ? [`--${name}:${value}`] : [];
  });

  return `:root{${colors.join(';')};color-scheme:${style.colorScheme === 'light' ? 'light' : 'dark'}}`;
};

const STYLE = [
  'html{height:100%}',
  'body{display:grid;place-items:center;min-height:100%;margin:0;background:var(--bg-solid);color:var(--muted);font:16px/1.5 system-ui,sans-serif}',
  'main{width:min(100% - 48px,44rem);padding:32px 0}',
  'header{text-align:center}',
  'h1{margin:0 0 6px;color:var(--text);font-size:1.25rem;font-weight:500}',
  'p{margin:0;color:var(--dim);font-size:.95rem}',
  'h2{margin:0;color:var(--dim);font-size:.85rem;font-weight:500}',
  '.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:30px;margin:36px 0 12px}',
  'input{position:absolute;opacity:0;pointer-events:none}',
  'nav{display:flex;gap:2px;padding:2px;border:1px solid var(--border-subtle);border-radius:8px}',
  'label{padding:3px 10px;border-radius:6px;color:var(--dim);font-size:.85rem;cursor:pointer}',
  'label:hover{color:var(--text)}',
  'label span{margin-left:6px;font-variant-numeric:tabular-nums;opacity:.7}',
  '#proxied:checked~.bar [for=proxied],#local:checked~.bar [for=local]{background:var(--border-subtle);color:var(--text)}',
  '#proxied:focus-visible~.bar [for=proxied],#local:focus-visible~.bar [for=local]{outline:1px solid var(--teal)}',
  '#proxied:checked~.local,#local:checked~.proxied{display:none}',
  'ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:10px;margin:0;padding:0;list-style:none}',
  'li{display:grid}',
  'a{display:grid;grid-template-columns:36px minmax(0,1fr);align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border-subtle);border-radius:10px;background:var(--panel-dark-solid);color:inherit;text-decoration:none;transition:border-color .12s,background .12s}',
  'a:hover,a:focus-visible{border-color:var(--teal);background:var(--panel-solid);outline:none}',
  '.icon{display:grid;place-items:center;width:36px;height:36px;border-radius:8px;background:var(--border-subtle);color:var(--text);font-weight:600;overflow:hidden}',
  '.icon img{width:22px;height:22px;object-fit:contain}',
  '.text{display:flex;flex-direction:column;min-width:0}',
  'strong,.owner{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  'strong{color:var(--text);font-weight:500}',
  'code{color:var(--teal);font:.8rem ui-monospace,monospace;overflow-wrap:anywhere}',
  '.owner{color:var(--dim);font-size:.8rem}',
].join('');

const address = ({ url, port }: StartServer) => {
  try {
    return new URL(url).host;
  } catch {
    return `localhost:${port}`;
  }
};

// A server with no title goes by its name, or by its port when localhost is all the name it has.
const initial = (server: StartServer) =>
  (server.title.trim() || address(server).replace(/^localhost:/, ''))[0] ?? '';

// The icon loads straight from the server: the start page runs in the pane, beside it.
const badge = (server: StartServer) =>
  server.icon
    ? `<span class="icon"><img src="${escape(server.icon)}" alt=""></span>`
    : `<span class="icon" aria-hidden="true">${escape(initial(server).toUpperCase())}</span>`;

const card = (server: StartServer) => {
  const { url, title, owner } = server;
  const owned = owner ? `<span class="owner">${escape(owner)}</span>` : '';
  const host = escape(address(server));

  // The address is what tells one worktree's server from another's, so a long one wraps whole.
  const name = title ? `<strong>${escape(title)}</strong>` : '';

  return `<li><a href="${escape(url)}">${badge(server)}<span class="text">${name}<code>${host}</code>${owned}</span></a></li>`;
};

const HEADING = '<h2>Running on this machine</h2>';

const list = (servers: StartServer[], group = '') =>
  `<ul${group && ` class="${group}"`}>${servers.map(card).join('')}</ul>`;

const tab = (id: string, name: string, count: number) =>
  `<label for="${id}">${name}<span>${count}</span></label>`;

// Radio buttons make the tabs, so the page needs no script: the one checked shows its list.
const tabs = (proxied: StartServer[], local: StartServer[]) =>
  `<input type="radio" name="group" id="proxied" checked><input type="radio" name="group" id="local"><div class="bar">${HEADING}<nav>${tab('proxied', 'Proxied', proxied.length)}${tab('local', 'Localhost', local.length)}</nav></div>${list(proxied, 'proxied')}${list(local, 'local')}`;

// Servers behind the managed proxy go by its names; one found by its port has only localhost.
const running = (servers: StartServer[]) => {
  const proxied = servers.filter((server) => !address(server).startsWith('localhost:'));
  const local = servers.filter((server) => !proxied.includes(server));

  if (proxied.length && local.length) return tabs(proxied, local);

  return servers.length ? `<div class="bar">${HEADING}</div>${list(servers)}` : '';
};

/**
 * A blank tab in the owner's theme: its title is the marker the backend finds over CDP, and the
 * page offers the web servers running on this machine, the proxied ones on a tab before the rest.
 */
export const startPage = (tab: string, servers: StartServer[], theme: string) =>
  `<!doctype html><title>visor:${escape(tab)}</title><style>${theme}${STYLE}</style><main><header><h1>Browser ready</h1><p>Enter an address above, or Visor opens pages here while it works.</p></header>${running(servers)}</main>`;
