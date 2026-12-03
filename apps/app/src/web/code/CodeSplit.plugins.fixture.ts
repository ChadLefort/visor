import type { BunPlugin } from 'bun';

const TERMINAL_STAND_IN = `
  import { useEffect, useRef } from 'react';

  export const TerminalView = ({ takeFocus = true, onDirectory }) => {
    const host = useRef(null);

    useEffect(() => {
      onDirectory('/repo');

      if (takeFocus) host.current?.focus();
    }, []);

    return (
      <div className="terminal-view">
        <div ref={host} className="terminal-host" data-terminal-host tabIndex={0} contentEditable />
      </div>
    );
  };
`;

// A terminal that takes focus and types nowhere, in place of the real one and its WebAssembly.
const terminal: BunPlugin = {
  name: 'code-split-terminal',
  setup: (build) => {
    build.onLoad({ filter: /\/TerminalView\.tsx$/ }, () => ({
      contents: TERMINAL_STAND_IN,
      loader: 'tsx',
    }));
  },
};

export default [terminal];
