import type { BunPlugin } from 'bun';

const TERMINAL_STAND_IN = `
  import { useEffect, useRef } from 'react';

  const Host = ({ takeFocus }) => {
    const host = useRef(null);

    useEffect(() => {
      if (takeFocus) host.current?.focus();
    }, []);

    return (
      <div className="terminal-view">
        <div ref={host} className="terminal-host" data-terminal-host tabIndex={0} contentEditable />
      </div>
    );
  };

  export const TerminalView = ({ takeFocus = true, onDirectory }) => {
    useEffect(() => onDirectory?.('/repo'), []);

    return <Host takeFocus={takeFocus} />;
  };

  export const RexTerminalView = ({ id, takeFocus, onActivity }) => {
    useEffect(() => onActivity(id, 'live'), []);

    return <Host takeFocus={takeFocus} />;
  };
`;

export const terminalStandIn: BunPlugin = {
  name: 'terminal-stand-in',
  setup: (build) => {
    build.onLoad({ filter: /\/(Rex)?TerminalView\.tsx$/ }, () => ({
      contents: TERMINAL_STAND_IN,
      loader: 'tsx',
    }));
  },
};
