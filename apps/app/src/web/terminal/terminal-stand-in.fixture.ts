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

export const terminalStandIn: BunPlugin = {
  name: 'terminal-stand-in',
  setup: (build) => {
    build.onLoad({ filter: /\/TerminalView\.tsx$/ }, () => ({
      contents: TERMINAL_STAND_IN,
      loader: 'tsx',
    }));
  },
};
