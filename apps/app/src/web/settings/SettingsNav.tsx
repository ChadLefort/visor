import { Link } from '@tanstack/react-router';
import type { SettingsValues } from '@visor/shared/settings';
import { Button, Input, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowLeft, ChevronRight, Search, X } from 'lucide-react';
import { type FC, useId, useRef, useState } from 'react';
import { Focusable, SearchField } from 'react-aria-components';

import { SidebarToggle } from '~/web/shell/SidebarToggle';
import { useSidebarCommand } from '~/web/shell/useSidebarCommand';

import { GROUP_ICONS, GROUPS, type Section } from './sections';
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
                  <span>
                    <Highlight text={label} query={query} />
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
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
      const Icon = GROUP_ICONS[group];

      return listed.length ? (
        <section key={group} aria-label={group}>
          <h2>
            <Icon size={14} aria-hidden="true" />
            {group}
          </h2>
          <ul className="settings-rows" {...{ [VIM.list]: true }}>
            {listed.map((section) => {
              const summary = values && section.summary?.(values);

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
                    <span>{section.title}</span>
                    {summary && <span className="settings-row-value">{summary}</span>}
                    <ChevronRight size={16} aria-hidden="true" />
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
  /** On a phone the results replace the list, since there's no page beside it. */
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
