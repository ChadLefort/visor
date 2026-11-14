import { basename } from 'node:path';

import { TERMINAL_WORDMARK } from '@visor/brand/wordmark';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect, useState } from 'react';

import { runCapture } from '../utils/shell';

const formatTime = () =>
  new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

const useClock = () => {
  const [time, setTime] = useState(formatTime);

  useEffect(() => {
    const id = setInterval(() => setTime(formatTime()), 30_000);

    return () => clearInterval(id);
  }, []);

  return time;
};

// The checkout this runs in: its branch and its worktree's folder.
const useGitPlace = () => {
  const [place, setPlace] = useState({ branch: '', worktree: '' });

  useEffect(() => {
    void Promise.all([
      runCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
      runCapture('git', ['rev-parse', '--show-toplevel']),
    ]).then(([branch, top]) =>
      setPlace({
        branch: branch.exitCode === 0 ? branch.stdout.trim() : '',
        worktree: top.exitCode === 0 ? basename(top.stdout.trim()) : '',
      }),
    );
  }, []);

  return place;
};

type TitleBarProps = {
  /** Too few columns to name the worktree as well. */
  narrow: boolean;
};

/** The app's end-card wordmark, spaced out, with the branch, worktree and time across from it. */
export const TitleBar = ({ narrow }: TitleBarProps) => {
  const hex = useHex();

  const { branch, worktree } = useGitPlace();
  const time = useClock();

  return (
    <box flexDirection="row" flexShrink={0} height={1} justifyContent="space-between">
      <text flexShrink={0} fg={hex.primary}>
        {TERMINAL_WORDMARK}
      </text>
      <text flexShrink={1} fg={hex.muted} wrapMode="none">
        {branch && <span fg={hex.blue}>{`${icons.gitBranch} ${branch}  `}</span>}
        {!narrow && worktree && `${icons.worktree} ${worktree}  `}
        {`${icons.clock} ${time}`}
      </text>
    </box>
  );
};
