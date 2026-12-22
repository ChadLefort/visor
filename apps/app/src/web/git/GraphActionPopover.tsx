import { actionVerb, AGENT_ASK, insteadOf } from '@visor/shared/git/action-words';
import type { GitAction } from '@visor/shared/git/git';
import { Input } from '@visor/ui/controls/controls';
import { Cherry, Combine, FastForward, GitCompareArrows, GitMerge, Upload } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Dialog,
  Form,
  Heading,
  Menu,
  MenuItem,
  Popover,
  TextField,
} from 'react-aria-components';

import { PreviewBody } from './GitDialogs';
import type { PopoverState } from './graph-offers';
import '~/web/runs/assets/toolbar.css';

const ICONS: Partial<Record<GitAction['kind'], LucideIcon>> = {
  rebase: GitCompareArrows,
  merge: GitMerge,
  'fast-forward': FastForward,
  push: Upload,
  'cherry-pick': Cherry,
  rewrite: Combine,
};

type NameFormProps = { build: (name: string) => GitAction; choose: PopoverState['choose'] };

const NameForm: FC<NameFormProps> = ({ build, choose }) => {
  const [name, setName] = useState('');

  return (
    <Form
      className="git-offer-name"
      onSubmit={(event) => {
        event.preventDefault();

        if (name.trim()) choose(build(name.trim()));
      }}
    >
      <TextField
        aria-label="Branch name"
        className="git-offer-name-field"
        value={name}
        onChange={setName}
        autoFocus
      >
        <Input className="mono" placeholder="Branch name" />
      </TextField>
      <Button type="submit" className="button button-primary" isDisabled={!name.trim()}>
        Next
      </Button>
    </Form>
  );
};

type ConfirmStageProps = Pick<PopoverState, 'choose' | 'close' | 'confirm'> & {
  stage: Extract<PopoverState['open']['stage'], { kind: 'preview' | 'agent' }>;
};

const ConfirmStage: FC<ConfirmStageProps> = ({ stage, choose, close, confirm }) => {
  const { preview, action } = stage;
  const agent = stage.kind === 'agent';
  const instead = agent ? undefined : insteadOf(preview);

  return (
    <>
      <div className="git-offer-preview">
        {agent ? (
          <p className="git-preview-note">{stage.message}</p>
        ) : (
          <PreviewBody preview={preview} onAlternative={choose} />
        )}
      </div>
      <div className="git-offer-actions">
        <Button className="button button-quiet" onPress={close}>
          Cancel
        </Button>
        {instead ? (
          <Button
            className="button button-primary"
            autoFocus
            onPress={() => choose(instead.action)}
          >
            {instead.label}
          </Button>
        ) : (
          <Button
            className={preview.lost.length ? 'button button-danger' : 'button button-primary'}
            isDisabled={Boolean(preview.refused)}
            autoFocus
            onPress={() => confirm(action, preview, agent)}
          >
            {agent ? AGENT_ASK.confirm : actionVerb(action)}
          </Button>
        )}
      </div>
    </>
  );
};

type StageViewProps = { state: PopoverState };

const StageView: FC<StageViewProps> = ({ state: { open, choose, close, confirm } }) => {
  const { stage, title } = open;

  if (stage.kind === 'choose') {
    return (
      <Menu
        aria-label={title}
        className="run-actions-menu git-offer-menu"
        autoFocus="first"
        onAction={(key) => {
          const option = stage.options[Number(key)];

          if (option) choose(option.action);
        }}
      >
        {stage.options.map(({ label, detail, action }, index) => {
          const Icon = ICONS[action.kind];

          return (
            <MenuItem key={label} id={index} textValue={label}>
              {Icon ? <Icon size={14} aria-hidden="true" className="git-offer-icon" /> : <span />}
              <span className="git-offer-option">
                <span>{label}</span>
                {detail && <span className="git-offer-detail">{detail}</span>}
              </span>
            </MenuItem>
          );
        })}
      </Menu>
    );
  }

  if (stage.kind === 'name') return <NameForm build={stage.build} choose={choose} />;

  if (stage.kind === 'checking' || stage.kind === 'running') {
    return (
      <p className="git-offer-note" role="status">
        {stage.kind === 'checking' ? 'Checking what it would do…' : 'Running…'}
      </p>
    );
  }

  return <ConfirmStage stage={stage} choose={choose} close={close} confirm={confirm} />;
};

type GraphActionPopoverProps = { state: PopoverState };

export const GraphActionPopover: FC<GraphActionPopoverProps> = ({ state }) => {
  const anchor = useRef<HTMLSpanElement>(null);
  const { at, title } = state.open;

  return (
    <>
      <span
        ref={anchor}
        className="git-offer-anchor"
        style={{ left: at.x, top: at.y }}
        aria-hidden="true"
      />
      <Popover
        triggerRef={anchor}
        isOpen
        onOpenChange={(isOpen) => {
          if (!isOpen) state.close();
        }}
        placement="bottom start"
        offset={4}
        className="run-actions-popover git-offer"
      >
        <Dialog aria-label={title} className="git-offer-dialog">
          <Heading slot="title" className="git-offer-title">
            {title}
          </Heading>
          <StageView state={state} />
        </Dialog>
      </Popover>
    </>
  );
};
