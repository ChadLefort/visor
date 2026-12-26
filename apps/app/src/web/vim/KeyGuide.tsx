import { Link } from '@tanstack/react-router';
import {
  COMPLETION_KEYS,
  EDITOR_COMMANDS,
  EDITOR_KEYS,
  TEXT_OBJECT_KEYS,
} from '@visor/editor/vim/editor-keys';
import {
  definition,
  KEY_GROUPS,
  keyActions,
  keyLabelOf,
} from '@visor/shared/navigation/keybindings';
import { objectKeys } from '@visor/shared/object-keys';
import { IconButton, Modal } from '@visor/ui/controls/controls';
import { isMac, keysFor, useKeybindings } from '@visor/ui/keys/keymap';
import { CodeXml, X } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';

import '@visor/ui/vim/assets/vim.css';
import { KeyGroupIcon } from '@visor/ui/vim/KeyGroupIcon';

const GROUPS = objectKeys(KEY_GROUPS);

const EDITOR_GROUPS = [
  { title: 'File editor: Vim keys', keys: EDITOR_KEYS },
  { title: 'File editor: suggestions', keys: COMPLETION_KEYS },
  { title: 'File editor: Vim commands', keys: EDITOR_COMMANDS },
  { title: 'Text objects, after a or i', keys: TEXT_OBJECT_KEYS },
];

const EditorKeys: FC<(typeof EDITOR_GROUPS)[number]> = ({ title, keys }) => (
  <section aria-label={title}>
    <h3>
      <CodeXml size={14} style={{ color: 'var(--yellow)' }} aria-hidden="true" />
      {title}
    </h3>
    <dl>
      {keys.map(({ keys: key, label }) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>
            <kbd>{key}</kbd>
          </dd>
        </div>
      ))}
    </dl>
  </section>
);

// Each group's keys as they read on this computer, leaving out what has none.
const keyGroups = (mac: boolean) =>
  GROUPS.map((group) => ({
    group,
    rows: keyActions()
      .filter((action) => definition(action).group === group && !definition(action).macOnly)
      .map((action) => ({
        action,
        label: definition(action).label,
        keys: keysFor(action).flatMap((text) => keyLabelOf(text, mac) ?? []),
      }))
      .filter(({ keys }) => keys.length),
  })).filter(({ rows }) => rows.length);

const GroupKeys: FC<ReturnType<typeof keyGroups>[number]> = ({ group, rows }) => (
  <section aria-labelledby={`key-guide-${group}`}>
    <h3 id={`key-guide-${group}`}>
      <KeyGroupIcon group={group} />
      {KEY_GROUPS[group].label}
    </h3>
    <dl>
      {rows.map((row) => (
        <div key={row.action}>
          <dt>{row.label}</dt>
          <dd>
            {row.keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  </section>
);

type KeyGuideProps = { isOpen: boolean; onOpenChange: (open: boolean) => void };

export const KeyGuide: FC<KeyGuideProps> = ({ isOpen, onOpenChange }) => {
  useKeybindings();

  const groups = keyGroups(isMac());

  return (
    <ModalOverlay
      className="key-guide-overlay dialog-overlay"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable
    >
      <Modal className="key-guide-modal dialog-modal">
        <Dialog className="key-guide">
          <header className="key-guide-heading">
            <Heading slot="title">Keys</Heading>
            <Link
              to="/settings/$section"
              params={{ section: 'keyboard' }}
              onClick={() => onOpenChange(false)}
            >
              Change them in Settings
            </Link>
            <IconButton label="Close" slot="close">
              <X size={18} />
            </IconButton>
          </header>
          <div className="key-guide-groups">
            {EDITOR_GROUPS.map((group) => (
              <EditorKeys key={group.title} {...group} />
            ))}
            {groups.map((group) => (
              <GroupKeys key={group.group} {...group} />
            ))}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
