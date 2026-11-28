import { PROJECT_COLORS, PROJECT_ICONS } from '@visor/shared/projects';
import { Bone, lineWidth, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { repositoryName } from '~/web/repositories/RepositoryPicker';

import { projectStyle } from './project-style';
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

/**
 * Edit project on its way, as `EditProject` lays it out: its headings, labels and the bar colours,
 * which are fixed, show for real, and bones stand in for the fields and the icons. `path` is the
 * project's folder, which the page's address already names.
 */
export const ProjectEditSkeleton: FC<{ path?: string }> = ({ path }) => (
  <section className="project-edit" {...skeleton('Loading the project')}>
    <header className="project-edit-heading">
      <h1>Edit project</h1>
      {/* Folded, as the real one opens, and shut until it arrives. */}
      <details className="project-edit-folder">
        <summary tabIndex={-1} onClick={(event) => event.preventDefault()}>
          Project folder
          <span className="mono">{path ? repositoryName(path) : <Bone width={120} />}</span>
        </summary>
      </details>
    </header>
    <form>
      <Field label="Display name" index={0} />
      <Field label="Worktree folder" index={1}>
        <span className="field-description">
          Where this project's worktrees go. Leave it empty to keep them beside the project.
        </span>
      </Field>
      <Field label="Workflow" index={2}>
        <span className="field-description">
          For local tasks and chats in this project. Jira tickets follow their key's workflow.
        </span>
      </Field>
      <div className="field" style={wave(3)}>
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
      <div className="field" style={wave(4)}>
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
      <section className="project-preview" style={wave(5)}>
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
