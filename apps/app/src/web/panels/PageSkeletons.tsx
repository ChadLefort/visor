import {
  Bone,
  ButtonBone,
  Lines,
  lineWidth,
  range,
  skeleton,
  TextBone,
  wave,
} from '@visor/ui/feedback/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { EditorBarBones, ToolbarBones } from '~/web/shared/markdown-editor/EditorBones';
import './assets/panels.css';
import '~/web/shared/markdown-editor/assets/markdown-editor.css';
import '~/web/shared/markdown/assets/markdown.css';
import './assets/page-skeletons.css';

export const MenuTriggerBone: FC<{ text: string }> = ({ text }) => (
  <span className="filter-control">
    <span className="button button-quiet filter-menu-trigger" aria-hidden="true">
      <TextBone text={text} />
      <ChevronDown size={15} aria-hidden="true" />
    </span>
  </span>
);

export const CountBone: FC<{ count?: number }> = ({ count = 0 }) => (
  <span className="subtle-count">
    <TextBone text={String(count)} />
  </span>
);

type PageRowsSkeletonProps = {
  label: string;
  groups?: number[];
};

const RowSkeleton = ({ index }: { index: number }) => (
  <li style={wave(index)}>
    <span className="page-row">
      <Bone width={18} height={18} className="bone-round" />
      <span className="page-row-main">
        <span className="page-row-title">
          <Bone width={lineWidth(index + 1)} />
        </span>
        <span className="page-row-meta">
          <Bone width={28} />
          <Bone width={44} />
          <Bone width={180} />
          <Bone width={110} />
        </span>
      </span>
      <span className="page-row-side">
        <Bone width={96} height={24} className="bone-box" />
        <Bone width={110} />
      </span>
    </span>
  </li>
);

export const PageRowsSkeleton: FC<PageRowsSkeletonProps> = ({ label, groups = [3, 1] }) => (
  <div className="page-skeleton" {...skeleton(label)}>
    {groups.map((rows, group) => (
      <section key={group} className="page-card">
        <header className="page-card-heading">
          <Bone width={16} height={16} className="bone-icon" />
          <span className="mono">
            <Bone width={group ? 130 : 170} />
          </span>
        </header>
        <ul className="page-rows">
          {range(rows).map((row) => (
            <RowSkeleton key={row} index={group * 3 + row} />
          ))}
        </ul>
      </section>
    ))}
  </div>
);

type DetailHeaderBoneProps = {
  meta: ReactNode;
  metaHeight?: number;
  actions: ReactNode;
};

export const DetailHeaderBone: FC<DetailHeaderBoneProps> = ({ meta, metaHeight, actions }) => (
  <header className="pull-header">
    <div className="pull-header-text">
      <h1 className="bone-lines">
        <Bone width="58%" />
        <Bone width="36%" className="bone-phone-line" />
      </h1>
      <div
        className="pull-header-meta"
        style={metaHeight ? { minBlockSize: metaHeight } : undefined}
      >
        {meta}
      </div>
    </div>
    <div className="page-actions">{actions}</div>
  </header>
);

export const IconButtonBone: FC<{ className?: string }> = ({ className }) => {
  const button = (
    <span className="icon-button" aria-hidden="true">
      <Bone width={16} height={16} className="bone-round" />
    </span>
  );

  return className ? <span className={className}>{button}</span> : button;
};

type FeedCardBoneProps = {
  heading?: ReactNode;
  lines: number;
  phoneLines?: number;
  paragraphs?: boolean;
  height?: number;
  index: number;
};

export const FeedCardBone: FC<FeedCardBoneProps> = ({
  heading,
  lines,
  phoneLines = 0,
  paragraphs = false,
  height,
  index,
}) => (
  <article
    className="feed-card"
    style={{ ...wave(index + 2), ...(height ? { blockSize: height, overflow: 'hidden' } : {}) }}
  >
    <header className="feed-card-heading">
      {heading ?? (
        <>
          <Bone width={24} height={24} className="bone-round" />
          <Bone width={64} />
          <Bone width={index ? 80 : 140} />
        </>
      )}
    </header>
    {lines > 0 && (
      // Inside Markdown's own box, so the lines take its size and its spacing between blocks.
      <div className="feed-card-body markdown-body">
        <div className={paragraphs ? 'bone-lines bone-paragraphs' : 'bone-lines'}>
          <Lines count={lines} offset={index * 2} />
          {range(phoneLines).map((line) => (
            <Bone key={line} width={lineWidth(line + 3)} className="bone-phone-line" />
          ))}
        </div>
      </div>
    )}
  </article>
);

export const ComposerBone: FC = () => (
  <div className="feed-card feed-composer">
    <div className="markdown-editor" data-markdown-editor>
      <EditorBarBones
        label={<TextBone text="Add a comment" />}
        previewing={false}
        tabs={[<TextBone key="write" text="Write" />, <TextBone key="preview" text="Preview" />]}
      />
      <div className="markdown-editor-panel" data-markdown-editor-panel>
        <ToolbarBones />
        <div className="markdown-editor-field">
          <div className="cm-editor">
            <div className="cm-scroller">
              <div className="cm-content markdown-editor-stand-in">
                <Bone width="44%" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="feed-composer-actions">
      <ButtonBone label="Comment" className="button button-primary" />
    </div>
  </div>
);

type AsideSectionBoneProps = {
  title: string;
  actions?: number;
  children: ReactNode;
  index: number;
};

export const AsideSectionBone: FC<AsideSectionBoneProps> = ({
  title,
  actions = 0,
  children,
  index,
}) => (
  <section className="page-aside-section" style={wave(index + 1)}>
    {actions ? (
      <div className="aside-heading">
        <h2>{title}</h2>
        {range(actions).map((action) => (
          <span key={action} className="icon-button aside-heading-action" />
        ))}
      </div>
    ) : (
      <h2>{title}</h2>
    )}
    {children}
  </section>
);
