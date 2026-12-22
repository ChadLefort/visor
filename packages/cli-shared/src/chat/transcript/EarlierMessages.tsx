import type { ScrollBoxRenderable } from '@opentui/core';
import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { press } from '@visor/cli-shared/components/press';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

import type { TranscriptRow } from './transcript-rows';

export type Earlier = { more: boolean; loading: boolean; error: Error | null; show: () => void };

const Reading = () => {
  const hex = useHex();
  const spinner = spinnerAt(useFrame());

  return <text fg={hex.muted}>{`${spinner}  Reading earlier messages...`}</text>;
};

export const EarlierMessages = ({ earlier }: { earlier: Earlier }) => {
  const hex = useHex();
  const { more, loading, error, show } = earlier;

  if (loading) return <Reading />;

  if (error) {
    return (
      <text fg={hex.error} wrapMode="word" onMouseUp={press(show)}>
        {`${icons.warning}  ${errorMessage(error)} Press g to read earlier messages again.`}
      </text>
    );
  }

  return (
    more && (
      <text fg={hex.muted} onMouseUp={press(show)}>
        ↑ Earlier messages
      </text>
    )
  );
};

type EarlierScrollOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  rows: readonly TranscriptRow[];
  earlier?: Earlier;
};

export const useEarlierScroll = ({ box, rows, earlier }: EarlierScrollOptions) => {
  const shown = useRef<readonly TranscriptRow[]>([]);
  const idle = Boolean(earlier?.more && !earlier.loading && !earlier.error);

  useLayoutEffect(() => {
    const before = new Set(shown.current.map(({ id }) => id));
    const first = rows.findIndex(({ id }) => before.has(id));

    shown.current = rows;

    const view = box.current;
    const node = first > 0 ? view?.content.findDescendantById(rows[first]?.id ?? '') : undefined;

    if (view && node) view.afterLayout(view.anchor(node));
  }, [box, rows]);

  const readNearTop = useEffectEvent(() => {
    const view = box.current;

    if (view && idle && view.scrollTop < view.viewport.height) earlier?.show();
  });

  useEffect(() => {
    const view = box.current;

    if (!view || !idle) return;

    view.afterLayout(readNearTop);
    view.verticalScrollBar.on('change', readNearTop);

    return () => {
      view.verticalScrollBar.off('change', readNearTop);
    };
  }, [box, idle]);
};
