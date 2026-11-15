import { stepLogs } from '@visor/shared/ci/log';
import type { GithubCheckState } from '@visor/shared/github';
import type * as React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { loadLogEditor } from './log-editor-load';
import { LogView } from './LogView';
import { StepDisclosure } from './StepDisclosure';
import './assets/checks.css';

type Step = { name: string; state: GithubCheckState };

const useFailureScroll = (loaded: boolean, scrollToFailure: boolean | undefined) => {
  const list = useRef<HTMLOListElement>(null);

  useLayoutEffect(() => {
    const scroller = list.current;
    const failed = scroller?.querySelector<HTMLElement>('li[data-state="failed"]');

    if (!scrollToFailure || !loaded || !failed || !scroller) return;

    const observer = new ResizeObserver(() => {
      scroller.scrollTop = failed.offsetTop - scroller.offsetTop;

      if (failed.querySelector('.cm-editor')) observer.disconnect();
    });

    observer.observe(failed);

    return () => observer.disconnect();
  }, [loaded, scrollToFailure]);

  return list;
};

const useStepRows = (steps: Step[], text: string | undefined, onOpen: (() => void) | undefined) => {
  const { paired, extra } = stepLogs(steps, text);

  const rows = [
    ...paired.map(({ step, lines }) => ({ name: step.name, state: step.state, lines })),
    ...extra.map(({ name, lines }) => ({ name, state: 'neutral' as const, lines })),
  ];

  const [opened, setOpened] = useState<Set<number>>();

  const isOpen = (index: number) => opened?.has(index) ?? rows[index]?.state === 'failed';

  const toggle = (index: number, open: boolean) => {
    const next = new Set(rows.flatMap((_, item) => (isOpen(item) ? [item] : [])));

    if (open) next.add(index);
    else next.delete(index);

    setOpened(next);

    if (open) onOpen?.();
  };

  return { rows, isOpen, toggle };
};

type StepLogProps = {
  steps: Step[];
  /** The `gh run view --log` text; undefined until it loads. */
  text?: string;
  /** Only the log's end arrived, so the first steps can come up empty. */
  truncated?: boolean;
  /** Shown in an opened step while the log is unavailable, loading or failed. */
  pending?: React.ReactNode;
  /** Opening a step asks for the log when it loads on demand. */
  onOpen?: () => void;
  wrap?: boolean;
  scrollToFailure?: boolean;
};

// Like GitHub's job view: one row per step, its log nested inside, failures open.
export const StepLog: React.FC<StepLogProps> = ({
  steps,
  text,
  truncated,
  pending,
  onOpen,
  wrap,
  scrollToFailure,
}) => {
  const { rows, isOpen, toggle } = useStepRows(steps, text, onOpen);
  const list = useFailureScroll(text !== undefined, scrollToFailure);

  if (!rows.length) return <p className="checks-note">This job has no steps yet.</p>;

  return (
    <>
      {truncated && (
        <p className="checks-note">Showing the end of a long log. Open GitHub for the full log.</p>
      )}
      <ol
        className="step-log"
        ref={list}
        data-vim-pane={scrollToFailure ? 'checks-log' : undefined}
        data-vim-scroll={scrollToFailure || undefined}
        tabIndex={scrollToFailure ? 0 : undefined}
      >
        {rows.map((row, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Steps keep their order; the position tells same-named steps apart.
          <li key={`${row.name}:${index}`} data-state={row.state}>
            <StepDisclosure
              name={row.name}
              state={row.state}
              count={row.lines?.length}
              open={isOpen(index)}
              onToggle={(open) => toggle(index, open)}
            >
              <StepBody
                lines={row.lines}
                loaded={text !== undefined}
                pending={pending}
                wrap={wrap}
              />
            </StepDisclosure>
          </li>
        ))}
      </ol>
    </>
  );
};

const StepBody: React.FC<{
  lines?: string[];
  loaded: boolean;
  pending: React.ReactNode;
  wrap?: boolean;
}> = ({ lines, loaded, pending, wrap }) => {
  // An open step's log is on its way, so its editor loads alongside rather than after.
  useEffect(() => {
    if (!loaded) void loadLogEditor();
  }, [loaded]);

  if (!loaded) return pending ?? <p className="checks-note">Reading the log…</p>;

  if (!lines) return <p className="checks-note">No log output for this step.</p>;

  return <LogView text={lines.join('\n')} wrap={wrap} />;
};
