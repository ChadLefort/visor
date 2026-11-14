import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

import * as z from 'zod';

const RuntimeSchema = z.object({
  version: z.string().min(1),
  revision: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  binaryBytes: z.number().int().positive(),
});

const BuildSchema = z.looseObject({ mainProcess: z.string().optional() });

const RecordSchema = z.object({ visorRuntime: RuntimeSchema });

type Runtime = z.infer<typeof RuntimeSchema>;

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The Bun running this build, as the app records it in `build.json` to check at launch. */
export const describeRuntime = (bytes: Uint8Array): Runtime => ({
  version: Bun.version,
  revision: Bun.revision,
  sha256: sha256(bytes),
  binaryBytes: bytes.length,
});

/** The `build.json` in `directory`: Electrobun's build metadata and the runtime Visor records in it. */
export const readBuild = async (directory: string) =>
  BuildSchema.parse(await Bun.file(join(directory, 'build.json')).json());

/** Records `runtime` in the `build.json` in `directory`, keeping whatever else it holds. */
export const recordRuntime = async (directory: string, runtime: Runtime) => {
  const file = Bun.file(join(directory, 'build.json'));
  const metadata = (await file.exists()) ? await readBuild(directory) : {};

  await Bun.write(
    file,
    JSON.stringify({
      ...metadata,
      runtimeVersions: { bun: runtime.version },
      visorRuntime: runtime,
    }),
  );
};

export const recordedRuntime = async (directory: string) => {
  const record = RecordSchema.safeParse(
    await readBuild(directory).catch(
      () =>
        /* The schema below turns unreadable build metadata into an integrity failure. */ undefined,
    ),
  );

  if (!record.success) throw new Error("Visor's build doesn't record its Bun runtime.");

  return record.data.visorRuntime;
};

export const verifyRuntimeBytes = (bytes: Uint8Array, runtime: Runtime) => {
  if (bytes.length !== runtime.binaryBytes || sha256(bytes) !== runtime.sha256)
    throw new Error('Bun executable differs from the one Visor was built with.');
};

/** Checks the Bun running the app is the one its build recorded, in `build.json` beside `resources`. */
export const verifyBundledRuntime = async (resources: string) => {
  const runtime = await recordedRuntime(resolve(resources, '..'));

  verifyRuntimeBytes(await Bun.file(process.execPath).bytes(), runtime);
};
