import { Line } from '@visor/cli-shared/components/Line';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Need } from '@visor/shared/needs-you/listed-needs';

import { ChatMark } from './ChatMark';
import { markOf, NeedTitle, needWords } from './need-words';

const FIRST_TO_SHRINK = 100;
const WORDS_KEPT = 16;

const NeedLine = ({ need }: { need: Need }) => {
  const hex = useHex();
  const words = needWords(need);

  return (
    <box flexDirection="row" justifyContent="space-between" gap={2} flexGrow={1} flexShrink={1}>
      <Line fg={hex.text}>
        {need.kind === 'item' ? <ChatMark ticket={need.item} /> : markOf(need.need)}
        {'  '}
        {need.kind === 'item' ? need.item.summary : <NeedTitle need={need.need} />}
      </Line>
      <box
        flexDirection="row"
        flexShrink={FIRST_TO_SHRINK}
        minWidth={Math.min(words.length, WORDS_KEPT)}
      >
        <Line fg={hex.muted}>{words}</Line>
      </box>
    </box>
  );
};

export const needRow = (need: Need, run: () => void): PageRow => ({
  id: need.id,
  start: <NeedLine need={need} />,
  run,
});
