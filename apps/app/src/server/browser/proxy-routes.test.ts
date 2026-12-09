import { expect, test } from 'bun:test';

import { proxyRoutes } from './proxy-routes';

test('reads the names the proxy routes to workspaces, with the local port behind each', () => {
  const router = (rule: string, service: string, status = 'enabled') => ({
    entryPoints: ['web'],
    rule,
    service,
    status,
  });

  const upstream = (url: string) => ({ loadBalancer: { servers: [{ url }] }, status: 'enabled' });

  // Trimmed from a running proxy's `/api/rawdata`: file routes for host processes, a container's
  // route from the Docker provider, and the dashboard.
  const data = {
    routers: {
      'aaaa-teacher-client@file': router(
        'Host(`proj-2.app.shop.localhost`)',
        'aaaa-teacher-client',
      ),
      'aaaa-teacher-api@file': router('Host(`proj-2.api.shop.localhost`)', 'aaaa-teacher-api'),
      'bbbb-web@docker': router('Host(`proj-1.web.shop.localhost`)', 'bbbb-web'),
      'dashboard@docker': router('Host(`proxy.visor.localhost`)', 'api@internal'),
      'off@file': router('Host(`proj-3.app.shop.localhost`)', 'off', 'disabled'),
      'paths@file': router('Host(`proj-4.app.shop.localhost`) && PathPrefix(`/v2`)', 'paths'),
      'again@file': router('Host(`proj-2.app.shop.localhost`)', 'aaaa-teacher-api'),
      'away@docker': router('Host(`shop.example.com`)', 'bbbb-web'),
    },
    services: {
      'aaaa-teacher-client@file': upstream('http://host.docker.internal:3001'),
      'aaaa-teacher-api@file': upstream('http://host.docker.internal:3000'),
      'bbbb-web@docker': upstream('http://172.18.0.4:5173'),
      'api@internal': { status: 'enabled' },
    },
  };

  expect(proxyRoutes(data)).toEqual([
    { host: 'proj-1.web.shop.localhost' },
    { host: 'proj-2.api.shop.localhost', port: 3000 },
    { host: 'proj-2.app.shop.localhost', port: 3001 },
  ]);
  expect(proxyRoutes({ routers: [] })).toEqual([]);
  expect(proxyRoutes('404 page not found')).toEqual([]);
});
