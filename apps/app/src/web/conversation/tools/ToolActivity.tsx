import type { TicketStage } from '@visor/shared/chats/ticket';
import type { LiveTool, Message } from '@visor/shared/chats/transcript';
import type { MessageImage } from '@visor/shared/images/attachments';
import { toolInfo, toolKind } from '@visor/shared/tools/tool-catalog';
import type { ToolKind, ToolMetadata } from '@visor/shared/tools/tool-catalog';
import { toolPresentation } from '@visor/shared/transcript/tool-presentation';
import type { ToolPresentation } from '@visor/shared/transcript/tool-presentation';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import {
  Bot,
  ChevronRight,
  FileText,
  Flag,
  FolderGit2,
  Globe,
  ImagePlus,
  ListChecks,
  MessageCircleQuestion,
  PencilLine,
  Plug,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type * as React from 'react';
import { useState } from 'react';

import { ImageGallery } from '~/web/shared/attachments/ImageAttachments';

import { skillReader, useSkillYaml } from '../messages/skill-presentation';
import { OutputBox } from './OutputBox';
import { ToolFullScreen } from './ToolFullScreen';
import { ToolOutput } from './ToolOutput';
import '../assets/activity.css';

type ToolState = 'requested' | 'running' | 'output' | 'error';

type ToolActivityProps = {
  name: string;
  arguments?: string;
  output: string;
  state: ToolState;
  images?: MessageImage[];
  edit?: Message['toolEdit'];
  onOpen?: () => void;
  earlier?: boolean;
  stages?: readonly TicketStage[];
};

const TOOL_ICONS = {
  file: FileText,
  edit: PencilLine,
  flag: Flag,
  folder: FolderGit2,
  agent: Bot,
  checklist: ListChecks,
  question: MessageCircleQuestion,
  search: Search,
  globe: Globe,
  image: ImagePlus,
  terminal: Terminal,
} satisfies Record<NonNullable<ToolMetadata['icon']>, LucideIcon>;

const ToolIcon = ({ name, state }: { name: string; state: ToolState }) => {
  if (state === 'running') return <LoadingRing />;

  if (name.startsWith('mcp__')) return <Plug size={16} aria-hidden="true" />;

  const icon = toolInfo(name)?.icon;
  const Icon = icon ? TOOL_ICONS[icon] : Wrench;

  return <Icon size={16} aria-hidden="true" />;
};

const KIND_ICONS: Record<ToolKind, LucideIcon> = {
  command: Terminal,
  file: FileText,
  edit: PencilLine,
  web: Globe,
  mcp: Plug,
  other: Wrench,
};

export const ToolKindIcon = ({ kind }: { kind: ToolKind }) => {
  const Icon = KIND_ICONS[kind];

  return <Icon data-kind={kind} size={16} aria-hidden="true" />;
};

const EditStats = ({ added, removed }: { added: number; removed: number }) => (
  <>
    {added > 0 && <span className="activity-added">+{added}</span>}
    {removed > 0 && <span className="activity-removed">−{removed}</span>}
  </>
);

type SubjectProps = { presentation: ToolPresentation };

const Subject = ({ presentation: { command, subject, subjectParts } }: SubjectProps) => (
  <span
    className="activity-subject"
    data-command={command ? '' : undefined}
    data-path={!command && subjectParts.lead ? '' : undefined}
  >
    {subjectParts.lead && <span className="activity-subject-lead">{subjectParts.lead}</span>}
    {subjectParts.strong && <span className="activity-subject-strong">{subjectParts.strong}</span>}
    {subjectParts.rest || (subjectParts.strong ? '' : subject)}
  </span>
);

// Output is the normal case, and a failure says so in its own line, so only these say anything.
const STATE_LABELS: Record<ToolState, string> = {
  requested: 'requested',
  running: 'running',
  output: '',
  error: '',
};

const ToolActivity: React.FC<ToolActivityProps> = ({
  name,
  arguments: args = '',
  output,
  state,
  images,
  edit,
  onOpen,
  earlier,
  stages,
}) => {
  const yaml = useSkillYaml(toolInfo(name)?.role === 'read' && args.includes('SKILL.md'));
  const skill = yaml && skillReader(yaml);
  const [expanded, setExpanded] = useState(false);
  const error = state === 'error';

  const presentation = toolPresentation(name, args, output, error, edit, skill, expanded, stages);

  const shown = (
    <ToolOutput
      presentation={presentation}
      fallback={state === 'running' ? 'Waiting for output…' : 'No output returned.'}
      running={state === 'running'}
    />
  );

  return (
    <article
      className={`tool-activity ${state === 'error' ? 'tool-activity-error' : ''}`}
      data-kind={toolKind(name)}
      data-earlier={earlier || undefined}
    >
      <details
        className="activity-disclosure"
        onToggle={(event) => {
          if (event.target !== event.currentTarget) return;

          setExpanded(event.currentTarget.open);

          if (event.currentTarget.open) onOpen?.();
        }}
      >
        <summary>
          <ToolIcon name={name} state={state} />
          <span className="activity-heading">
            <span className="activity-title">
              <span
                className={
                  presentation.command && presentation.subject ? 'sr-only' : 'activity-label'
                }
              >
                {presentation.label}
              </span>
              {presentation.subject && <Subject presentation={presentation} />}
            </span>
            {presentation.note && (
              <span className="activity-note" data-state={state}>
                {presentation.note}
              </span>
            )}
          </span>
          <span className="activity-state" data-state={state}>
            {STATE_LABELS[state] || (presentation.stats && <EditStats {...presentation.stats} />)}
          </span>
          <ChevronRight className="activity-chevron" size={14} aria-hidden="true" />
        </summary>
        <div className="activity-content">
          {expanded && (
            <ToolFullScreen label={presentation.label} subject={presentation.subject}>
              {shown}
            </ToolFullScreen>
          )}
          {expanded && <OutputBox running={state === 'running'}>{shown}</OutputBox>}
        </div>
      </details>
      {images && <ImageGallery images={images} label={`Images from ${presentation.label}`} />}
    </article>
  );
};

const toolState = (message: Message, liveTool?: LiveTool) => {
  if (liveTool) return 'running';

  if (message.error) return 'error';

  return message.toolPhase === 'call' ? 'requested' : 'output';
};

type ToolCallRowProps = Pick<ToolActivityProps, 'onOpen' | 'earlier' | 'stages'> & {
  message: Message;
  liveTool?: LiveTool;
};

export const ToolCallRow = ({ message, liveTool, onOpen, earlier, stages }: ToolCallRowProps) => (
  <ToolActivity
    name={message.toolName ?? 'Tool output'}
    arguments={message.toolArguments || liveTool?.arguments}
    output={liveTool?.output ?? message.text}
    state={toolState(message, liveTool)}
    images={message.images}
    edit={message.toolEdit}
    onOpen={onOpen}
    earlier={earlier}
    stages={stages}
  />
);
