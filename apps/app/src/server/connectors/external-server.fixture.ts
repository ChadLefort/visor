const servers: Bun.Server<undefined>[] = [];

export const serveExternal = (answer: (request: Request) => Response) => {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answer });

  servers.push(server);

  return server;
};

export const stopExternalServers = async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
};
