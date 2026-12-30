import { SITE_ORIGIN } from '@visor/shared/site';
import type { APIRoute } from 'astro';

// oxlint-disable-next-line visor/comments -- Lighthouse calls Content-Signal an error in robots.txt, so public/_headers sends it instead
export const GET: APIRoute = () =>
  new Response(
    ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`, ''].join('\n'),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } },
  );
