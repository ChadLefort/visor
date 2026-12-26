import { Link } from '@tanstack/react-router';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { Input, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { morph } from '@visor/ui/controls/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button, Focusable, SearchField } from 'react-aria-components';

import { waitingAddress } from '~/web/panes/saved/saved-panes';
import { addressOf, usePaneWindow } from '~/web/panes/window/pane-window';
import { SidebarToggle } from '~/web/shell/SidebarToggle';
import { useSidebarCommand } from '~/web/shell/useSidebarCommand';

import { SECTION_ICONS } from './section-icons';
import { GROUPS } from './sections';
import type { Section } from './sections';
import { searchSettings } from './settings-search';

type SettingsSearchProps = { query: string; onQueryChange: (query: string) => void };

const SettingsSearch: FC<SettingsSearchProps> = ({ query, onQueryChange }) => (
  <div className="settings-search" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <SearchField
      className="search-field"
      aria-label="Search settings"
      value={query}
      onChange={onQueryChange}
    >
      <Search size={16} aria-hidden="true" />
      <Input noPasswordManager placeholder="Search settings" />
      <Button slot="clear" className="icon-button" aria-label="Clear search">
        <X size={14} aria-hidden="true" />
      </Button>
    </SearchField>
  </div>
);

type HighlightProps = { text: string; query: string };

const Highlight: FC<HighlightProps> = ({ text, query }) => {
  const term = query.trim();
  const at = text.toLowerCase().indexOf(term.toLowerCase());

  if (!term || at < 0) return text;

  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + term.length)}</mark>
      {text.slice(at + term.length)}
    </>
  );
};

type SettingsResultsProps = {
  sections: readonly Section[];
  query: string;
  onOpen: () => void;
};

export const SettingsResults: FC<SettingsResultsProps> = ({ sections, query, onOpen }) => {
  const found = searchSettings(sections, query);

  return (
    <section className="settings-results" aria-label="Search results" {...{ [VIM.pane]: true }}>
      <h1>Results for “{query.trim()}”</h1>
      {!found.length && <p className="settings-results-empty">No settings match.</p>}
      {found.map(({ section, results }) => (
        <section key={section.id} aria-label={section.title}>
          <h2>
            {section.group === section.title
              ? section.title
              : `${section.group} › ${section.title}`}
          </h2>
          <ul className="settings-rows" {...{ [VIM.list]: true }}>
            {results.map(({ label, setting }) => (
              <li key={setting ?? section.id}>
                <Link
                  to="/settings/$section"
                  params={{ section: section.id }}
                  search={(previous) => ({
                    ...previous,
                    setting,
                    project: undefined,
                    file: undefined,
                    memory: undefined,
                    entries: undefined,
                    part: undefined,
                  })}
                  {...{ [VIM.item]: true }}
                  onClick={onOpen}
                >
                  <span className="settings-row-title">
                    <Highlight text={label} query={query} />
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="settings-row-chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
};

type SectionListProps = { sections: readonly Section[]; values?: SettingsValues };

const SectionList: FC<SectionListProps> = ({ sections, values }) => (
  <div className="settings-nav-groups" {...{ [VIM.pane]: true }}>
    {GROUPS.map((group) => {
      const listed = sections.filter((section) => section.group === group);

      return listed.length ? (
        <section key={group} aria-label={group}>
          <h2>{group}</h2>
          <ul className="settings-rows" {...{ [VIM.list]: true }}>
            {listed.map((section) => {
              const summary = values && section.summary?.(values);
              const Icon = SECTION_ICONS[section.id];

              return (
                <li key={section.id}>
                  <Link
                    to="/settings/$section"
                    params={{ section: section.id }}
                    search={(previous) => ({
                      ...previous,
                      setting: undefined,
                      project: undefined,
                      file: undefined,
                      memory: undefined,
                      entries: undefined,
                      part: undefined,
                    })}
                    {...{ [VIM.item]: true }}
                  >
                    <Icon size={15} aria-hidden="true" className="settings-row-icon" />
                    <span className="settings-row-title">{section.title}</span>
                    {summary && <span className="settings-row-value">{summary}</span>}
                    <ChevronRight size={16} aria-hidden="true" className="settings-row-chevron" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null;
    })}
  </div>
);

type SearchCountProps = { sections: readonly Section[]; query: string };

const SearchCount: FC<SearchCountProps> = ({ sections, query }) => {
  const found = searchSettings(sections, query);
  const count = found.reduce((total, { results: matched }) => total + matched.length, 0);

  return (
    <p className="settings-search-count" role="status">
      {count === 1 ? '1 match' : `${count} matches`} in{' '}
      {found.length === 1 ? '1 section' : `${found.length} sections`}.
    </p>
  );
};

type SettingsNavProps = {
  sections: readonly Section[];
  values?: SettingsValues;
  query: string;
  onQueryChange: (query: string) => void;
  results: boolean;
};

export const SettingsNav: FC<SettingsNavProps> = ({
  sections,
  values,
  query,
  onQueryChange,
  results,
}) => {
  // Settings opens with its sections showing and leaves the workspace's collapse preference alone.
  const [collapsed, setCollapsed] = useState(false);
  const nav = useRef<HTMLElement>(null);

  // The sidebar it sits in is what folds.
  const layout = {
    collapsed,
    toggle: () => morph(nav.current?.parentElement ?? null, () => setCollapsed(!collapsed)),
  };

  useSidebarCommand(layout);

  const contentId = useId();
  const panes = usePaneWindow(({ split }) => (split ? addressOf(split) : waitingAddress()));

  return (
    <nav
      ref={nav}
      className="settings-nav"
      aria-label="Settings sections"
      data-collapsed={!results && collapsed ? true : undefined}
    >
      <header className="settings-heading">
        <TooltipTrigger>
          <Focusable>
            <Link
              to="/"
              href={panes}
              search={(previous) => previous}
              className="settings-back"
              aria-label="Back to Visor"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </Link>
          </Focusable>
          <Tooltip>Back to Visor</Tooltip>
        </TooltipTrigger>
        <h1>Settings</h1>
        {!results && <SidebarToggle contentId={contentId} layout={layout} />}
      </header>
      <div className="settings-nav-content" id={contentId}>
        <SettingsSearch query={query} onQueryChange={onQueryChange} />
        {query.trim() && results && (
          <SettingsResults sections={sections} query={query} onOpen={() => onQueryChange('')} />
        )}
        {query.trim() && !results && <SearchCount sections={sections} query={query} />}
        {!query.trim() && <SectionList sections={sections} values={values} />}
      </div>
    </nav>
  );
};
