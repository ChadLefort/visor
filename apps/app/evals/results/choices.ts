import type { ScriptChoice } from '../chats/case';
import type { ChatResult } from './record';

export const KINDS: readonly ScriptChoice[] = ['better', 'worse', 'either'];

const share = (chats: readonly ChatResult[], fits: (chat: ChatResult) => boolean) => ({
  count: chats.filter(fits).length,
  of: chats.length,
});

const usedScript = ({ scripts }: ChatResult) => scripts > 0;

export const scriptUse = (chats: readonly ChatResult[]) => {
  const offered = chats.filter(({ codemode }) => codemode);

  return KINDS.flatMap((kind) => {
    const these = offered.filter(({ script }) => script === kind);

    return these.length ? [{ kind, ...share(these, usedScript) }] : [];
  });
};

const SIZES = [
  { name: '0-1', most: 1 },
  { name: '2-3', most: 3 },
  { name: '4-6', most: 6 },
  { name: '7+', most: Infinity },
];

export const scriptUseBySize = (chats: readonly ChatResult[]) => {
  const offered = chats.filter(({ codemode }) => codemode);

  return SIZES.map(({ name, most }, index) => {
    const least = (SIZES[index - 1]?.most ?? -1) + 1;

    return {
      name,
      ...share(
        offered.filter(({ calls }) => calls.length >= least && calls.length <= most),
        usedScript,
      ),
    };
  });
};
