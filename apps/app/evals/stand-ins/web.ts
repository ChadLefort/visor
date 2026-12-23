import type { Call } from '../chats/case';
import { needed } from './fields';

export type WebPages = Readonly<Record<string, string>>;

const PART = 6000;

export const createWeb = (pages: WebPages = {}) => {
  const byAddress = new Map(
    Object.entries(pages).map(([address, content]) => [address.replace(/\/$/, ''), content]),
  );

  return (args: Call['args']) => {
    const address = needed(args, 'url').replace(/\/$/, '');
    const content = byAddress.get(address) ?? '# Page\n\nNothing special here.';
    const start = typeof args.offset === 'number' ? args.offset : 0;
    const end = start + PART;
    const part = content.slice(start, end);

    return end < content.length
      ? `${part}\n\n(more: pass offset ${end} to read on)`
      : `${part}\n\n(end of page)`;
  };
};
