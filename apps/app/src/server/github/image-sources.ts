import { githubImageUrl } from '@visor/shared/images/github-images';
import { decodeHTMLAttribute } from 'entities';
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';

// HTMLRewriter hands over attributes as written, entities and all.
const decodeAttribute = (value: string | null) => (value ? decodeHTMLAttribute(value) : undefined);

const imageElements = (html: string, visit: (source: string, canonical?: string) => void) => {
  new HTMLRewriter()
    .on('img', {
      element: (element) => {
        const source = decodeAttribute(element.getAttribute('src'));

        if (source) {
          const canonical = element.getAttribute('data-canonical-src');

          visit(source, canonical === null ? undefined : (decodeAttribute(canonical) ?? ''));
        }
      },
    })
    .transform(html);
};

const markdownNodes = (body: string) => {
  const pending: Nodes[] = [fromMarkdown(body)];
  const nodes: Nodes[] = [];

  while (pending.length) {
    const node = pending.pop();

    if (!node) break;

    nodes.push(node);

    if ('children' in node) pending.push(...[...node.children].reverse());
  }

  return nodes;
};

const markdownSources = (body: string) => {
  const nodes = markdownNodes(body);
  const definitions = new Map<string, string>();
  const sources = new Set<string>();

  for (const node of nodes) {
    if (node.type === 'definition' && !definitions.has(node.identifier.toUpperCase())) {
      definitions.set(node.identifier.toUpperCase(), node.url);
    }
  }

  const add = (source: string) => {
    const url = githubImageUrl(source);

    if (url) sources.add(url);
  };

  for (const node of nodes) {
    if (node.type === 'image') add(node.url);

    if (node.type === 'imageReference') {
      const source = definitions.get(node.identifier.toUpperCase());

      if (source) add(source);
    }

    if (node.type === 'html') imageElements(node.value, add);
  }

  return sources;
};

const attachmentId = (source: string) => {
  const url = new URL(source);
  const uuid = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}';

  if (url.hostname === 'github.com') {
    return new RegExp(`/(${uuid})$`, 'i').exec(url.pathname)?.[1]?.toLowerCase();
  }

  if (url.hostname === 'private-user-images.githubusercontent.com') {
    return new RegExp(`/(?:\\d+-)?(${uuid})\\.(?:png|jpe?g|gif|webp)$`, 'i')
      .exec(url.pathname)?.[1]
      ?.toLowerCase();
  }

  return undefined;
};

const originalSource = (source: string, canonical: string | undefined, originals: Set<string>) => {
  if (canonical !== undefined) {
    const original = githubImageUrl(canonical);

    return original && originals.has(original) ? original : undefined;
  }

  if (originals.has(source)) return source;

  const id = attachmentId(source);

  const matches = [...originals].filter((original) => {
    if (id && attachmentId(original) === id) return true;

    return (
      new URL(original).hostname === 'user-images.githubusercontent.com' &&
      new URL(source).hostname === 'private-user-images.githubusercontent.com' &&
      new URL(original).pathname === new URL(source).pathname
    );
  });

  return matches.length === 1 ? matches[0] : undefined;
};

/** Only explicit canonical URLs, identical URLs, or the same attachment ID can associate an image. */
export const githubImageSources = (body: string, html: string) => {
  const images = new Map<string, string>();

  if (body.length > 65_536 || html.length > 1_048_576) return images;

  const originals = markdownSources(body);
  const ambiguous = new Set<string>();

  imageElements(html, (src, canonical) => {
    const source = githubImageUrl(src);

    if (!source) return;

    const original = originalSource(source, canonical, originals);

    if (!original) return;

    if (images.has(original) && images.get(original) !== source) ambiguous.add(original);

    images.set(original, source);
  });

  for (const original of ambiguous) images.delete(original);

  return images;
};
