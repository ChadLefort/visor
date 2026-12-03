import { EditorView } from '@codemirror/view';
import { Button } from '@visor/ui/controls/controls';
import { useLayoutEffect, useState } from 'react';
import { Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { LogView } from './LogView';
import './log-editor.fixture.css';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const lines = Array.from({ length: 50_100 }, (_, index) => {
  const prefix = index === 0 ? '##[group]' : index === 1 ? '##[error]' : '';

  const body =
    index === 2
      ? '##[endgroup]'
      : `${prefix}Line ${index + 1}: build 🛠️ 日本語 é ${index % 97 === 0 ? 'wrapped 🚀 漢字 '.repeat(80) : 'output'}`;

  return `2026-01-02T03:04:05.000Z ${body}`;
});

Object.assign(window, {
  logView: () => {
    const element = document.querySelector<HTMLElement>('.cm-editor');

    return element ? EditorView.findFromDOM(element) : null;
  },
});

const Fixture = () => {
  const [text, setText] = useState(lines.join('\n'));
  const [expanded, setExpanded] = useState(true);

  useLayoutEffect(() => {
    Object.assign(window, { logText: setText, logExpanded: setExpanded });
  }, []);

  return (
    <main className="log-fixture">
      <ol className="step-log">
        <li>
          <Disclosure isExpanded={expanded} onExpandedChange={setExpanded}>
            <Heading level={4}>
              <Button slot="trigger" className="step-log-row">
                Build output
              </Button>
            </Heading>
            <DisclosurePanel className="step-log-panel">
              {expanded && <LogView text={text} />}
            </DisclosurePanel>
          </Disclosure>
        </li>
        <li className="step-log-row">Following step</li>
      </ol>
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <Fixture />
    </PreferencesProvider>,
  );
}
