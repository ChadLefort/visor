export const BACKEND_PORT = 3141;

export const DEMO_PORT = 3142;

export const freePort = () => {
  const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
  const { port } = listener;

  listener.stop(true);

  return port;
};
