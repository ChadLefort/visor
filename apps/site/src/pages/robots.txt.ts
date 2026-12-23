import { SITE_ORIGIN } from '@visor/shared/site';
import type { APIRoute } from 'astro';

// oxlint-disable-next-line visor/comments -- Lighthouse rejects a directive Cloudflare documents
// Search engines, agents looking something up and crawlers gathering pages for models are all
// welcome. public/_headers says the same in Content-Signal, which Lighthouse calls an error in here.
export const GET: APIRoute = () =>
  new Response(
    ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`, ''].join('\n'),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } },
  );
