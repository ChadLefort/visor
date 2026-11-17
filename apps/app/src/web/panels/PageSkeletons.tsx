import { Bone, Lines, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { FORMATS } from '@/web/shared/markdown-editor/formats';
import './assets/panels.css';
import '@/web/shared/markdown-editor/assets/markdown-editor.css';
import '@/web/shared/markdown/assets/markdown.css';
import './assets/page-skeletons.css';

/**
 * A bone exactly as wide as `text` sets, for a fixed word like a tab's or a button's, or a value
 * remembered from the last visit: the text is laid out unseen under the bone.
 */
export const TextBone: FC<{ text: string }> = ({ text }) => (
  <span className="bone bone-text" aria-hidden="true">
    {text}
  </span>
);

type ButtonBoneProps = {
  label: string;
  /** Its icon's place before the label. */
  icon?: boolean;
  /** The button's own classes, so the bone takes its size; drawn quiet whatever its kind. */
  className?: string;
};

/** A button on its way: its outline at the size its label gives it, with bones for its content. */
export const ButtonBone: FC<ButtonBoneProps> = ({ label, icon = false, className = 'button' }) => (
  <span className={`${className} button-bone`} aria-hidden="true">
    {icon && <Bone width={16} height={16} className="bone-icon" />}
    <TextBone text={label} />
  </span>
);

/** A filter menu's trigger on its way, as wide as the words it will show. */
export const MenuTriggerBone: FC<{ text: string }> = ({ text }) => (
  <span className="filter-control">
    <span className="button button-quiet filter-menu-trigger" aria-hidden="true">
      <TextBone text={text} />
      <ChevronDown size={15} aria-hidden="true" />
    </span>
  </span>
);

/** A count's pill with a bone for its number, as wide as the count it last had. */
export const CountBone: FC<{ count?: number }> = ({ count = 0 }) => (
  <span className="subtle-count">
    <TextBone text={String(count)} />
  </span>
);

type PageRowsSkeletonProps = {
  label: string;
  /** Rows in each card, one card per entry, like pull requests grouped by repository. */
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

/** Cards of rows, like GitHub's pull requests: a heading per card, then each row's title and meta. */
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
  /** The facts under the title, like a state pill, a branch and a time. */
  meta: ReactNode;
  /** The header's buttons, as `ButtonBone`s at their own sizes. */
  actions: ReactNode;
};

/**
 * A pull request's, run's or Jira issue's header: the title, a line on a wide screen and two on a
 * phone, where titles wrap, then its facts, beside its actions.
 */
export const DetailHeaderBone: FC<DetailHeaderBoneProps> = ({ meta, actions }) => (
  <header className="pull-header">
    <div className="pull-header-text">
      <h1 className="bone-lines">
        <Bone width="58%" />
        <Bone width="36%" className="bone-phone-line" />
      </h1>
      <div className="pull-header-meta">{meta}</div>
    </div>
    <div className="page-actions">{actions}</div>
  </header>
);

/** A quiet icon button, like refresh in an item page's header, in the wrapper it sits in if any. */
export const IconButtonBone: FC<{ className?: string }> = ({ className }) => {
  const button = (
    <span className="icon-button" aria-hidden="true">
      <Bone width={16} height={16} className="bone-round" />
    </span>
  );

  return className ? <span className={className}>{button}</span> : button;
};

type FeedCardBoneProps = {
  /** The heading's content; an avatar and a name by default, like a comment's. */
  heading?: ReactNode;
  /** Its body's lines, or none for a card that's only its heading, like a review's. */
  lines: number;
  /** More lines a phone's narrow column wraps the text onto. */
  phoneLines?: number;
  /** The lines are paragraphs, a heading or a list's items, apart as Markdown sets them. */
  paragraphs?: boolean;
  /** How tall the card it stands for was last time, when that's known; its lines fit inside. */
  height?: number;
  index: number;
};

/** A card of the feed: its heading, then its body's lines. */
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

/**
 * The comment box at the end of the feed, as the editor's stand-in draws it while its code loads:
 * the label and tabs, the toolbar's buttons, the field, then the button to send.
 */
export const ComposerBone: FC = () => (
  <div className="feed-card feed-composer">
    <div className="markdown-editor" data-markdown-editor>
      <div className="markdown-editor-bar">
        <span className="markdown-editor-label" data-setting-label>
          <TextBone text="Add a comment" />
        </span>
        <div className="markdown-editor-controls">
          <div className="markdown-editor-tabs">
            <span className="markdown-editor-tab" data-selected>
              <TextBone text="Write" />
            </span>
            <span className="markdown-editor-tab">
              <TextBone text="Preview" />
            </span>
          </div>
          <span className="icon-button markdown-editor-focus" />
        </div>
      </div>
      <div className="markdown-editor-panel" data-markdown-editor-panel>
        <div className="markdown-toolbar">
          {FORMATS.map((format) => (
            <span key={format.label} className="icon-button" />
          ))}
        </div>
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
  /** Its title, which is fixed, so it shows for real. */
  title: string;
  /** Its heading's buttons, like Edit or Add, each a square at the right edge. */
  actions?: number;
  children: ReactNode;
  index: number;
};

/** A section of the column beside the feed: its heading, then what it holds. */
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
