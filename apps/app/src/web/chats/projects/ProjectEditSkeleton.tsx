import { MEMORY_WORDS } from '@visor/shared/agents/memory';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { PROJECT_COLORS, PROJECT_ICONS } from '@visor/shared/projects/projects';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { Bone, lineWidth, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import type { FC, ReactNode } from 'react';

import { useInstalledTools } from '~/web/data/installed-tools';

import { projectStyle } from './project-style';
import '~/web/settings/assets/budget-slider.css';
import '~/web/settings/assets/settings-slider.css';
import '../assets/chat.css';
import '../assets/project.css';

const Field: FC<{ label: string; index: number; children?: ReactNode }> = ({
  label,
  index,
  children,
}) => (
  <div className="field" style={wave(index)}>
    <span className="react-aria-Label">{label}</span>
    <Bone height="var(--control-height)" className="bone-field" />
    {children}
  </div>
);

const VmFieldSkeleton: FC<{ index: number }> = ({ index }) =>
  useInstalledTools()?.vm === true && (
    <Field label={VM_WORDS.runsIn} index={index}>
      <span className="field-description">{VM_WORDS.project}</span>
    </Field>
  );

const BudgetFieldSkeleton: FC<{ index: number }> = ({ index }) => (
  <div className="budget-slider" style={wave(index)}>
    <div className="settings-slider">
      <span className="react-aria-Label">{MEMORY_WORDS.projectBudget}</span>
      <output className="react-aria-SliderOutput">
        <Bone width={180} />
      </output>
      <div className="settings-slider-track">
        <span className="settings-slider-thumb" />
      </div>
      <span className="budget-slider-about">
        <Bone width={160} />
      </span>
    </div>
    <span className="button button-quiet budget-slider-reset" data-disabled>
      Use the global budget
    </span>
  </div>
);

export const ProjectEditSkeleton: FC<{ path?: string }> = ({ path }) => (
  <section className="project-edit" {...skeleton('Loading the project')}>
    <header className="project-edit-heading">
      <h1>Edit project</h1>
      <details className="project-edit-folder">
        <summary tabIndex={-1} onClick={(event) => event.preventDefault()}>
          Project directory
          <span className="mono">{path ? repositoryName(path) : <Bone width={120} />}</span>
        </summary>
      </details>
    </header>
    <form>
      <Field label="Display name" index={0} />
      <Field label="Worktree directory" index={1}>
        <span className="field-description">
          Where this project's worktrees go. Leave it empty to keep them beside the project.
        </span>
      </Field>
      <VmFieldSkeleton index={2} />
      <Field label="Workflow" index={3}>
        <span className="field-description">
          For local tasks and chats in this project. Jira tickets follow their key's workflow.
        </span>
      </Field>
      <BudgetFieldSkeleton index={4} />
      <div className="field" style={wave(5)}>
        <span className="react-aria-Label">Bar color</span>
        <div className="segmented project-color-choices">
          {PROJECT_COLORS.map((color) => (
            <span
              key={color}
              className="segment project-choice"
              style={projectStyle({ path: '', name: '', color })}
            >
              <span className="project-swatch" />
              {color.charAt(0).toUpperCase() + color.slice(1)}
            </span>
          ))}
        </div>
      </div>
      <div className="field" style={wave(6)}>
        <span className="react-aria-Label">Icon</span>
        <div className="segmented project-icon-choices">
          {PROJECT_ICONS.map((icon, index) => (
            <span key={icon} className="segment project-choice">
              <Bone width={18} height={18} className="bone-icon" />
              <Bone width={lineWidth(index + 4)} />
            </span>
          ))}
        </div>
      </div>
      <section className="project-preview" style={wave(7)}>
        <h2>Sidebar preview</h2>
        <div className="card project-preview-surface">
          <div className="project-row">
            <Bone width={16} height={16} className="bone-icon" />
            <Bone width="40%" />
          </div>
        </div>
      </section>
      <footer className="project-edit-actions">
        <span className="button button-quiet" data-disabled>
          Cancel
        </span>
        <span className="button button-primary" data-disabled>
          Save
        </span>
      </footer>
    </form>
    <p className="project-edit-files">
      <span>Instructions and subagents</span>
      This project's AGENTS.md and its own subagents, in Settings.
    </p>
  </section>
);
