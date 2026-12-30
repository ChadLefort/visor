import { afterEach } from 'bun:test';

export const keepEnvironment = (...names: string[]) => {
  const kept = names.map((name) => [name, process.env[name]] as const);

  afterEach(() => {
    for (const [name, value] of kept) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
};
