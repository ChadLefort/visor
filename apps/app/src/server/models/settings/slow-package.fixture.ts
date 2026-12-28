import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const writeSlowPackage = async (agentDir: string) => {
  const directory = join(agentDir, 'slow');
  const signal = `visor-slow-package-${crypto.randomUUID()}`;
  const started = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();

  Reflect.set(globalThis, signal, async () => {
    started.resolve();
    await finished.promise;
    Reflect.deleteProperty(globalThis, signal);
  });

  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({ name: 'slow', type: 'module', pi: { extensions: ['./index.ts'] } }),
  );
  await writeFile(
    join(directory, 'index.ts'),
    `export default async (pi) => {
      await globalThis[${JSON.stringify(signal)}]();
      pi.registerProvider({
        id: 'subscription',
        name: 'Subscription',
        auth: { apiKey: { name: 'Key', resolve: async () => undefined } },
        getModels: () => [],
      });
    };`,
  );
  await writeFile(join(agentDir, 'settings.json'), JSON.stringify({ packages: [directory] }));

  return { started: started.promise, finish: finished.resolve };
};
