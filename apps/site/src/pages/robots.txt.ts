import { SITE_ORIGIN } from '@visor/shared/site';
import type { APIRoute } from 'astro';

// Search engines, agents looking something up and crawlers gathering pages for models are all
// welcome. See https://contentsignals.org for what Content-Signal means.
export const GET: APIRoute = () =>
  new Response(
    [
      'User-agent: *',
      'Content-Signal: search=yes, ai-train=yes, ai-input=yes',
      'Allow: /',
      '',
      `Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`,
      '',
    ].join('\n'),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } },
  );
