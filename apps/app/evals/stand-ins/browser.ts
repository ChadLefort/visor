import type { Call } from '../chats/case';
import { needed, text } from './fields';

type Fields = ReadonlyMap<string, string>;

type Page = {
  lines: readonly string[] | ((fields: Fields) => readonly string[]);
  clicks?: Readonly<Record<string, string | ((fields: Fields) => string | undefined)>>;
};

export type Site = Readonly<Record<string, Page>>;

const UNKNOWN: Page = { lines: ['- heading "It looks right"'] };

const LABEL = /"([^"]*)"/;

const labelOf = (line: string) => LABEL.exec(line)?.[1] ?? line;

const LOOKS = new Set(['snapshot', 'screenshot']);

export const createBrowser = (site: Site) => {
  const fields = new Map<string, string>();

  let address: string | undefined;

  const page = () => (address === undefined ? undefined : (site[address] ?? UNKNOWN));

  const linesNow = () => {
    const lines = page()?.lines ?? [];

    return typeof lines === 'function' ? lines(fields) : lines;
  };

  const open = (url: string) => {
    address = url;

    return `opened ${url}`;
  };

  const labelFor = (node: string) => {
    const line = linesNow().find((each) =>
      /^e\d+$/.test(node)
        ? each.includes(`[${node}]`)
        : each.includes(node.split(' in ')[0] ?? node),
    );

    if (!line) throw new Error(`Nothing on the page is ${node} after waiting 10 seconds.`);

    return labelOf(line);
  };

  const click = (node: string) => {
    const target = page()?.clicks?.[labelFor(node)];
    const next = typeof target === 'function' ? target(fields) : target;

    if (next) address = next;

    return `clicked ${node}`;
  };

  const fill = (node: string, value: string) => {
    fields.set(labelFor(node), value);

    return `filled ${node}`;
  };

  const look = (args: Call['args']) => {
    if (address === undefined) throw new Error('No browser page is open.');

    const lines = linesNow();
    const awaited = text(args, 'waitFor');

    if (awaited && !lines.some((line) => line.includes(awaited))) {
      throw new Error(`${awaited} didn't show within 10 seconds.`);
    }

    return [`page 1 ${address}`, ...lines].join('\n');
  };

  const screen = (args: Call['args']) => {
    const action = text(args, 'action') ?? '';

    if (LOOKS.has(action)) return look(args);

    switch (action) {
      case 'open':
      case 'navigate':
        return open(needed(args, 'url'));
      case 'list':
        return address === undefined ? 'No screens are open.' : `page:1 ${address}`;
      case 'click':
        return click(needed(args, 'node'));
      case 'type':
        return fill(needed(args, 'node'), text(args, 'text') ?? '');
      default:
        return 'Done.';
    }
  };

  return { screen, fill };
};

export type Browser = ReturnType<typeof createBrowser>;
