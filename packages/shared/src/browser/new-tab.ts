import { PROXY_DASHBOARD_HOST } from '../cli/managed-services';
import type { Site } from '../sites/sites';
import { samePage } from './new-tab-choices';
import type { Favorite, NewTabSection, NewTabSectionId } from './new-tab-choices';
import { searchAddress, typedAddress } from './search-engine';
import type { SearchEngine } from './search-engine';

export type NewTabPage = { url: string; title: string; icon?: string };

export type NewTabItem = NewTabPage & { address: string };

export type NewTabCard = { id: string; key: string; title: string; items: NewTabItem[] };

export type NewTabGroup = {
  id: NewTabSectionId;
  items: NewTabItem[];
  cards: NewTabCard[];
  dashboard?: string;
};

type NewTabSite = Pick<Site, 'title' | 'localUrl' | 'running' | 'icon' | 'port' | 'owner'>;

type NewTabContent = {
  sections: readonly NewTabSection[];
  favorites: readonly Favorite[];
  sites?: readonly NewTabSite[];
  recents: readonly NewTabPage[];
  query: string;
};

export const RECENTS_SHOWN = 8;

const shortAddress = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '');

const pageItem = ({ url, title, icon }: NewTabPage): NewTabItem => ({
  url,
  title: title.trim() || shortAddress(url),
  address: shortAddress(url),
  ...(icon ? { icon } : {}),
});

const hostOf = (url: string) => URL.parse(url)?.hostname ?? '';

const placeOf = ({ owner, localUrl }: NewTabSite) => {
  const labels = hostOf(localUrl)
    .replace(/\.localhost$/, '')
    .split('.');

  if (owner) {
    return {
      id: owner.key,
      key: owner.key.startsWith('chat-') ? '' : owner.key,
      title: owner.label.startsWith(`${owner.key} · `)
        ? owner.label.slice(owner.key.length + 3)
        : owner.label,
      service: owner.service ?? labels[1] ?? labels[0] ?? '',
    };
  }

  const [workspace = '', service, project = ''] = labels;

  return service === undefined
    ? { id: workspace, key: '', title: workspace, service: workspace }
    : { id: `${workspace}.${project}`, key: workspace, title: project, service };
};

const cardsOf = (sites: readonly NewTabSite[]) => {
  const cards = new Map<string, NewTabCard>();

  for (const site of sites) {
    const { id, key, title, service } = placeOf(site);
    const card = cards.get(id) ?? { id, key, title, items: [] };

    card.items.push(pageItem({ url: site.localUrl, title: service, icon: site.icon }));
    cards.set(id, card);
  }

  return [...cards.values()];
};

const localItem = ({ localUrl, title, icon, owner }: NewTabSite) =>
  pageItem({ url: localUrl, title: title.trim() || (owner?.service ?? ''), icon });

const byPort = (site: NewTabSite) => {
  const { key, title, service } = placeOf(site);

  return pageItem({
    url: site.port ? `http://localhost:${site.port}/` : site.localUrl,
    title: [...new Set([key || title, service])].join(' '),
    icon: site.icon,
  });
};

const oncePerPage = (items: readonly NewTabItem[]) =>
  [...new Map(items.toReversed().map((item) => [samePage(item.url), item])).values()].toReversed();

const wordsOf = (query: string) =>
  query
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split(/\s+/)
    .filter(Boolean);

const matches = (words: readonly string[], ...texts: string[]) => {
  const text = texts.join(' ').toLowerCase();

  return words.every((word) => text.includes(word));
};

const SERVER_SECTIONS: readonly NewTabSectionId[] = ['proxied', 'localhost'];

const drawn = ({ sections, sites }: NewTabContent) => {
  const on = sections.filter((section) => section.on).map(({ id }) => id);
  const waiting = sites ? -1 : on.findIndex((id) => SERVER_SECTIONS.includes(id));

  return waiting < 0 ? on : on.slice(0, waiting);
};

export const newTabPage = (content: NewTabContent) => {
  const { sections, favorites, recents, query } = content;
  const words = wordsOf(query);
  const running = (content.sites ?? []).filter((site) => site.running);
  const dashboard = running.find(({ localUrl }) => hostOf(localUrl) === PROXY_DASHBOARD_HOST);
  const servers = running.filter((site) => site !== dashboard);
  const proxied = servers.filter(({ localUrl }) => hostOf(localUrl).endsWith('.localhost'));
  const direct = servers.filter((site) => !proxied.includes(site));
  const isOn = (id: NewTabSectionId) => sections.some((section) => section.id === id && section.on);

  const found = (items: NewTabItem[]) =>
    items.filter(({ title, address }) => matches(words, title, address));

  const siteIcon = (url: string) =>
    running.find(({ localUrl }) => samePage(localUrl) === samePage(url))?.icon;

  const build: Record<
    NewTabSectionId,
    () => Pick<NewTabGroup, 'dashboard'> & Partial<NewTabGroup>
  > = {
    favorites: () => ({
      items: found(
        favorites.map((page) => pageItem({ ...page, icon: siteIcon(page.url) ?? page.icon })),
      ),
    }),
    proxied: () => ({
      cards: cardsOf(proxied).flatMap((card) => {
        const items = card.items.filter(({ title, address }) =>
          matches(words, card.key, card.title, title, address),
        );

        return items.length > 0 ? [{ ...card, items }] : [];
      }),
      ...(dashboard ? { dashboard: dashboard.localUrl } : {}),
    }),
    localhost: () => ({
      items: found(
        oncePerPage([...direct.map(localItem), ...(isOn('proxied') ? [] : proxied.map(byPort))]),
      ),
    }),
    recent: () => ({ items: found(recents.map(pageItem)).slice(0, RECENTS_SHOWN) }),
  };

  const groups = drawn(content)
    .map((id): NewTabGroup => ({ id, items: [], cards: [], ...build[id]() }))
    .filter(({ items, cards }) => items.length + cards.length > 0);

  return {
    groups,
    first: groups.flatMap(({ items, cards }) => [
      ...items,
      ...cards.flatMap((card) => card.items),
    ])[0],
    noServers:
      content.sites !== undefined &&
      servers.length === 0 &&
      words.length === 0 &&
      SERVER_SECTIONS.some(isOn),
  };
};

export const newTabReturn = (
  query: string,
  first: NewTabItem | undefined,
  engine: SearchEngine,
) => {
  const words = query.trim();

  if (words === '') return undefined;

  const typed = typedAddress(words);

  if (typed) return { url: typed, says: `Return opens ${shortAddress(typed)}` };

  if (first) {
    const { url, title, address } = first;

    return { url, says: `Return opens ${title === address ? title : `${title}, ${address}`}` };
  }

  const url = searchAddress(engine, words);

  return url ? { url, says: `Return searches ${engine.name} for "${words}"` } : undefined;
};
