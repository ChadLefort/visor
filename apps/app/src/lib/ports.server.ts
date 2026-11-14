/** The owner's backend listens here unless its settings say otherwise. */
export const BACKEND_PORT = 3141;

/** The everyday demo's default, beside the backend. */
export const DEMO_PORT = 3142;

/** A loopback port nothing is listening on, from the system: free when asked, so use it promptly. */
export const freePort = () => {
  const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => {} } });
  const { port } = listener;

  listener.stop(true);

  return port;
};
