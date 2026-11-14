import { defineTool } from '@earendil-works/pi-durable';
import { int, obj, opt, str } from '@earendil-works/pi-schema';
import type { WebFetchProvider, WebSearchProvider } from '@visor/shared/settings';
import { toolRegistration } from '@visor/shared/tool-catalog';
import { webUrl } from '@visor/shared/wire';
import type { Element, Nodes, Root } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { fromParse5 } from 'hast-util-from-parse5';
import { toMdast } from 'hast-util-to-mdast';
import { toText } from 'hast-util-to-text';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { parse } from 'parse5';
import * as z from 'zod';

import { textOutput } from '@/server/tools/text-output';

type WebPreferences = {
  webSearchProvider?: WebSearchProvider;
  webFetchProvider?: WebFetchProvider;
};

type WebOptions = {
  /** The owner's environment, read on each call so a restarted backend picks up new keys. */
  env?: () => NodeJS.ProcessEnv;
  /** The provider choices from Settings; unset ones try each service in turn. */
  preferences?: () => Promise<WebPreferences>;
  fetch?: typeof fetch;
};

type SearchResult = { title: string; url: string; description: string };

const PAGE_CHARACTERS = 20_000;
const MAX_BODY_BYTES = 5 * 1024 * 1024;

const NO_SEARCH_KEY =
  'Web search needs BRAVE_SEARCH_API_KEY or FIRECRAWL_API_KEY in the shell profile. Restart the backend after setting one.';

const missingKey = (name: string, service: string) =>
  new Error(
    `Settings choose ${service}, which needs ${name} in the shell profile. Set it and restart the backend, or pick another provider.`,
  );

// Comments, `<noscript>` and `<object>` fallbacks are only noise to an agent.
const IGNORED = { noscript: () => undefined, object: () => undefined };
const NODES = { comment: () => undefined };

const HIDING_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i;

// What a reader never sees stays out too, so a page can't slip an agent hidden instructions.
const hidden = ({ properties }: Element) =>
  (properties.hidden !== undefined && properties.hidden !== false) ||
  properties.ariaHidden === 'true' ||
  (typeof properties.style === 'string' && HIDING_STYLE.test(properties.style));

const dropHidden = (node: Root | Element) => {
  node.children = node.children.filter((child) => child.type !== 'element' || !hidden(child));

  for (const child of node.children) if (child.type === 'element') dropHidden(child);
};

// An SVG's own `<title>` names the drawing, not the page.
const findTitle = (node: Nodes): Element | undefined => {
  if (node.type === 'element' && node.tagName === 'title') return node;

  if (!('children' in node) || (node.type === 'element' && node.tagName === 'svg'))
    return undefined;

  for (const child of node.children) {
    const title = findTitle(child);

    if (title) return title;
  }

  return undefined;
};

const plainText = (html: string) => toText(fromHtml(html, { fragment: true })).trim();

/** A page as Markdown, for when Firecrawl is not available. */
export const htmlText = (html: string) => {
  // Parsed with scripting on, as a browser reads it, so a `<noscript>` stays out whole.
  const tree = fromParse5(parse(html));

  if (tree.type !== 'root') return { title: '', text: '' };

  const title = findTitle(tree);

  dropHidden(tree);

  const markdown = toMarkdown(toMdast(tree, { handlers: IGNORED, nodeHandlers: NODES }), {
    bullet: '-',
    extensions: [gfmToMarkdown()],
    handlers: { break: () => '\n' },
  });

  return { title: title ? toText(title).trim() : '', text: markdown.trim() };
};

const string = (value: unknown) => (typeof value === 'string' ? value : '');

// Firecrawl's snippets can be whole Markdown sections, so each becomes one short line.
const snippet = (text: string) => {
  const line = plainText(text).replace(/\s+/g, ' ');

  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
};

// What the search services answer; a result without an address is left out.
const ResultsSchema = z.array(z.unknown()).catch([]);

const ResultSchema = z.object({
  url: z.string(),
  title: z.unknown().optional(),
  description: z.unknown().optional(),
});

const BraveSchema = z.object({ web: z.object({ results: z.unknown().optional() }) });

const FirecrawlSchema = z.object({ data: z.unknown().optional() });

const FirecrawlDataSchema = z.object({ web: z.unknown().optional() });

const ScrapeSchema = z.object({
  data: z.object({
    markdown: z.string(),
    metadata: z.object({ title: z.unknown().optional() }).catch({}),
  }),
});

const results = (items: unknown): SearchResult[] =>
  ResultsSchema.parse(items).flatMap((item) => {
    const result = ResultSchema.safeParse(item);

    return result.success
      ? [
          {
            title: plainText(string(result.data.title)),
            url: result.data.url,
            description: snippet(string(result.data.description)),
          },
        ]
      : [];
  });

const key = (env: NodeJS.ProcessEnv, name: string) => env[name]?.trim() || undefined;

// Errors name the service and status only, never the request headers that carry a key.
const failed = (service: string, response: Response) =>
  new Error(
    `${service} answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`,
  );

const readJson = async (service: string, response: Response) => {
  if (!response.ok) throw failed(service, response);

  return (await response.json()) as unknown;
};

const httpUrl = (value: string) => {
  const url = webUrl(value);

  if (!url) throw new Error('Give a full http or https URL, without a user or password in it.');

  return url.href;
};

/** One page of a long text, with a note on how to read the next one. */
export const page = (text: string, offset = 0) => {
  const slice = text.slice(offset, offset + PAGE_CHARACTERS);
  const rest = text.length - offset - slice.length;

  return rest > 0
    ? `${slice}\n\n[${rest} more characters. Call web_fetch again with offset ${offset + slice.length}.]`
    : slice;
};

type Send = (url: string, init: RequestInit, signal?: AbortSignal) => Promise<Response>;

type WebClient = {
  env: () => NodeJS.ProcessEnv;
  preferences: () => Promise<WebPreferences>;
  send: Send;
};

const braveSearch = async (
  send: Send,
  brave: string,
  query: string,
  count: number,
  signal?: AbortSignal,
) => {
  const url = new URL('https://api.search.brave.com/res/v1/web/search');

  url.search = new URLSearchParams({ q: query, count: String(count) }).toString();

  const body = await readJson(
    'Brave Search',
    await send(
      url.href,
      { headers: { Accept: 'application/json', 'X-Subscription-Token': brave } },
      signal,
    ),
  );

  return {
    source: 'Brave Search',
    results: results(BraveSchema.safeParse(body).data?.web.results),
  };
};

const firecrawlSearch = async (
  send: Send,
  firecrawl: string,
  query: string,
  count: number,
  signal?: AbortSignal,
) => {
  const body = await readJson(
    'Firecrawl',
    await send(
      'https://api.firecrawl.dev/v2/search',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${firecrawl}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, limit: count }),
      },
      signal,
    ),
  );

  const data = FirecrawlSchema.safeParse(body).data?.data;
  const web = FirecrawlDataSchema.safeParse(data);

  return { source: 'Firecrawl', results: results(web.success ? web.data.web : data) };
};

const search = async (client: WebClient, query: string, count: number, signal?: AbortSignal) => {
  const brave = key(client.env(), 'BRAVE_SEARCH_API_KEY');
  const firecrawl = key(client.env(), 'FIRECRAWL_API_KEY');

  switch ((await client.preferences()).webSearchProvider) {
    case 'brave':
      if (!brave) throw missingKey('BRAVE_SEARCH_API_KEY', 'Brave Search');

      return braveSearch(client.send, brave, query, count, signal);
    case 'firecrawl':
      if (!firecrawl) throw missingKey('FIRECRAWL_API_KEY', 'Firecrawl');

      return firecrawlSearch(client.send, firecrawl, query, count, signal);
    default:
      if (brave) return braveSearch(client.send, brave, query, count, signal);

      if (firecrawl) return firecrawlSearch(client.send, firecrawl, query, count, signal);

      throw new Error(NO_SEARCH_KEY);
  }
};

const scrape = async (send: Send, url: string, firecrawl: string, signal?: AbortSignal) => {
  const body = await readJson(
    'Firecrawl',
    await send(
      'https://api.firecrawl.dev/v2/scrape',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${firecrawl}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, formats: ['markdown'], onlyMainContent: true }),
      },
      signal,
    ),
  );

  const scraped = ScrapeSchema.safeParse(body);

  if (!scraped.success) throw new Error('Firecrawl returned no page content.');

  const { markdown, metadata } = scraped.data.data;

  return { title: string(metadata.title), text: markdown, source: 'Firecrawl' };
};

const direct = async (send: Send, url: string, signal?: AbortSignal) => {
  const response = await send(
    url,
    { headers: { Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9' } },
    signal,
  );

  if (!response.ok) throw failed(new URL(url).host, response);

  const type = response.headers.get('content-type') ?? '';

  if (!/^(text\/|application\/(json|xml|xhtml\+xml))/.test(type))
    throw new Error(`The page is ${type || 'not text'}, which web_fetch cannot read.`);

  const bytes = await response.arrayBuffer();

  if (bytes.byteLength > MAX_BODY_BYTES) throw new Error('The page is larger than 5 MB.');

  const body = new TextDecoder().decode(bytes);

  if (!/html/.test(type)) return { title: '', text: body, source: 'direct fetch' };

  return { ...htmlText(body), source: 'direct fetch' };
};

// Firecrawl renders JavaScript and returns clean Markdown; a direct fetch is the fallback.
const read = async (client: WebClient, url: string, signal?: AbortSignal) => {
  const firecrawl = key(client.env(), 'FIRECRAWL_API_KEY');

  switch ((await client.preferences()).webFetchProvider) {
    case 'direct':
      return direct(client.send, url, signal);
    case 'firecrawl':
      if (!firecrawl) throw missingKey('FIRECRAWL_API_KEY', 'Firecrawl');

      return scrape(client.send, url, firecrawl, signal);
    default:
      if (!firecrawl) return direct(client.send, url, signal);

      try {
        return await scrape(client.send, url, firecrawl, signal);
      } catch (error) {
        if (signal?.aborted) throw error;

        return direct(client.send, url, signal).catch(() => {
          throw error;
        });
      }
  }
};

const webSearchTool = (client: WebClient) =>
  defineTool({
    ...toolRegistration('web_search'),
    description:
      'Search the web. Returns titles, URLs and snippets; read a result with `web_fetch`. Supports operators like site: and quotes.',
    parameters: obj({
      query: str({ minLength: 1, maxLength: 400 }),
      count: opt(int({ minimum: 1, maximum: 20 })),
    }),
    replay: 'safe',
    execute: async (args, _api, context) => {
      const found = await search(client, args.query, args.count ?? 8, context.abortSignal);

      const text = found.results.length
        ? found.results
            .map(
              (result, index) =>
                `${index + 1}. [${result.title || result.url}](${result.url})${result.description ? `\n   ${result.description}` : ''}`,
            )
            .join('\n')
        : 'No results.';

      return textOutput(`${text}\n\n(${found.source})`);
    },
  });

const webFetchTool = (client: WebClient) =>
  defineTool({
    ...toolRegistration('web_fetch'),
    description:
      'Read a web page as Markdown or text. Long pages come in parts; pass the offset the reply gives to read on.',
    parameters: obj({
      url: str({ minLength: 1, maxLength: 2000 }),
      offset: opt(int({ minimum: 0 })),
    }),
    replay: 'safe',
    execute: async (args, _api, context) => {
      const url = httpUrl(args.url);
      const fetched = await read(client, url, context.abortSignal);

      const heading = [fetched.title && `# ${fetched.title}`, `Source: ${url} (${fetched.source})`]
        .filter(Boolean)
        .join('\n');

      return textOutput(`${heading}\n\n${page(fetched.text, args.offset)}`);
    },
  });

export const createWebTools = (options: WebOptions = {}) => {
  const request = options.fetch ?? fetch;

  const client: WebClient = {
    env: options.env ?? (() => process.env),
    preferences: options.preferences ?? (async (): Promise<WebPreferences> => ({})),
    send: (url, init, signal) =>
      request(url, {
        ...init,
        redirect: 'follow',
        signal: AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]),
      }),
  };

  return [webSearchTool(client), webFetchTool(client)];
};
