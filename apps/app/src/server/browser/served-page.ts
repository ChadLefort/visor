import { isVisorPage, VISOR_TITLE } from '@visor/shared/sites/sites';
import { decodeHTML, decodeHTMLAttribute } from 'entities';
import * as z from 'zod/mini';

// HTMLRewriter hands over text and attributes as written, entities and all.
export const pageTitle = (html: string) => {
  const chunks: string[] = [];
  let done = false;

  new HTMLRewriter()
    .on('title', {
      text: (text) => {
        if (done) return;

        chunks.push(text.text);
        done = text.lastInTextNode;
      },
    })
    .transform(html);

  return decodeHTML(chunks.join('')).trim().slice(0, 200);
};

type IconLink = { href: string; type: string; sizes: string };

const iconScore = (link: IconLink) => {
  if (/svg/i.test(link.type) || /\.svg(?:$|\?)/i.test(link.href)) return Infinity;

  return Math.max(0, ...link.sizes.split(/\s+/).map((size) => Number.parseInt(size) || 0));
};

export const iconAddress = (html: string, page: string) => {
  const links: IconLink[] = [];

  new HTMLRewriter()
    .on('link[href]', {
      element: (link) => {
        const read = (name: string) => decodeHTMLAttribute(link.getAttribute(name) ?? '');

        if (!read('rel').toLowerCase().split(/\s+/).includes('icon') || !read('href')) return;

        links.push({ href: read('href'), type: read('type'), sizes: read('sizes') });
      },
    })
    .transform(html);

  const href = links.toSorted((a, b) => iconScore(b) - iconScore(a))[0]?.href;

  try {
    return new URL(href ?? '/favicon.ico', page).href;
  } catch {
    return new URL('/favicon.ico', page).href;
  }
};

const VisorManifestSchema = z.object({
  name: z.literal(VISOR_TITLE),
  short_name: z.literal(VISOR_TITLE),
});

/**
 * Another Visor here, like an agent's demo, isn't a site of the owner's. It serves Visor's app
 * manifest before sign-in, which tells it apart; a title alone could be anyone's.
 */
export const isVisor = async (
  { url, title }: { url: string; title: string },
  ask: (path: string) => Promise<Response>,
) => {
  if (!isVisorPage(title, url)) return false;

  try {
    const response = await ask('/manifest.webmanifest');

    if (!response.ok) {
      await response.body?.cancel();

      return false;
    }

    return VisorManifestSchema.safeParse(await response.json()).success;
  } catch {
    return false;
  }
};
