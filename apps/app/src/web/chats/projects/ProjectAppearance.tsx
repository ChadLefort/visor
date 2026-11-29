import {
  PROJECT_COLORS,
  PROJECT_ICONS,
  ProjectColorSchema,
  ProjectIconSchema,
} from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import { Check } from 'lucide-react';
import type { FC } from 'react';
import { Label, RadioButton, RadioField, RadioGroup } from 'react-aria-components';
import * as z from 'zod/mini';

import { projectStyle } from './project-style';
import { ProjectIcon } from './ProjectIcon';
// The preview is the sidebar's project row, drawn by its own rules.
import '../assets/chat.css';

const LABELS = {
  auto: 'Favicon',
  folder: 'Folder',
  code: 'Code',
  globe: 'Globe',
  terminal: 'Terminal',
  book: 'Book',
};

type ProjectAppearanceProps = {
  project: Project;
  onColorChange: (color: NonNullable<Project['color']>) => void;
  onIconChange: (icon: NonNullable<Project['icon']>) => void;
  isDisabled: boolean;
};

type ProjectColorChoiceProps = Pick<
  ProjectAppearanceProps,
  'project' | 'onColorChange' | 'isDisabled'
>;

const ProjectColorChoice: FC<ProjectColorChoiceProps> = ({
  project,
  onColorChange,
  isDisabled,
}) => (
  <RadioGroup
    className="field"
    value={project.color ?? 'default'}
    onChange={(value) => {
      if (z.validate(ProjectColorSchema, value)) onColorChange(value);
    }}
    isDisabled={isDisabled}
  >
    <Label>Bar color</Label>
    <div className="segmented project-color-choices">
      {PROJECT_COLORS.map((value) => (
        <RadioField key={value} value={value}>
          <RadioButton
            className="segment project-choice"
            style={projectStyle({ ...project, color: value })}
          >
            <span className="project-swatch" aria-hidden="true">
              <Check size={14} />
            </span>
            {value.charAt(0).toUpperCase() + value.slice(1)}
          </RadioButton>
        </RadioField>
      ))}
    </div>
  </RadioGroup>
);

export const ProjectAppearance: FC<ProjectAppearanceProps> = ({
  project,
  onColorChange,
  onIconChange,
  isDisabled,
}) => (
  <>
    <ProjectColorChoice project={project} onColorChange={onColorChange} isDisabled={isDisabled} />
    <RadioGroup
      className="field"
      value={project.icon ?? 'auto'}
      onChange={(value) => {
        if (z.validate(ProjectIconSchema, value)) onIconChange(value);
      }}
      isDisabled={isDisabled}
    >
      <Label>Icon</Label>
      <div className="segmented project-icon-choices">
        {PROJECT_ICONS.map((value) => (
          <RadioField key={value} value={value}>
            <RadioButton className="segment project-choice">
              <ProjectIcon project={{ ...project, icon: value }} size={18} />
              {LABELS[value]}
              <Check className="project-choice-check" size={14} aria-hidden="true" />
            </RadioButton>
          </RadioField>
        ))}
      </div>
    </RadioGroup>
    <section className="project-preview" aria-labelledby="project-preview-title">
      <h2 id="project-preview-title">Sidebar preview</h2>
      <div className="card project-preview-surface">
        <div
          className="project-row"
          style={projectStyle(project)}
          data-colored={Boolean(project.color && project.color !== 'default') || undefined}
        >
          <ProjectIcon project={project} />
          <span className="project-name" title={project.name}>
            {project.name || 'Project name'}
          </span>
        </div>
      </div>
    </section>
  </>
);
