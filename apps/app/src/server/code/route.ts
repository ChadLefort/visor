import { SYNTAX_THEMES } from '@visor/shared/appearance/themes';
import {
  CODE_SEARCH_MODES,
  CodeLintSchema,
  CodeMoveSchema,
  CodePathSchema,
  CodeReplaceSchema,
  CodeRestoreSchema,
  CodeSaveSchema,
} from '@visor/shared/code/code';
import type { CodeDirectory } from '@visor/shared/code/code';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { RequestError } from '@visor/shared/responses';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import { resolveEditorTarget } from './files/editor-target';
import { withQuickColors } from './highlight';
import type { createCodeView } from './view';

type Code = ReturnType<typeof createCodeView>;

const invalid = (message: string) => new RequestError('invalid-request', message);

const paramError = (name: string, limit: number) =>
  `Provide one ${name} of up to ${limit} characters.`;

const param = (name: string, limit: number) => {
  const error = paramError(name, limit);

  return z.string({ error }).min(1, { error }).max(limit, { error });
};

const optionalParam = (name: string, limit: number) => {
  const error = paramError(name, limit);

  return z.string({ error }).max(limit, { error }).default('');
};

const flag = z.union([z.string(), z.array(z.string())]).optional();

const FileQuerySchema = z.object({ folder: param('folder', 4096), path: param('path', 4096) });

const FileReadQuerySchema = FileQuerySchema.extend({
  theme: z
    .enum(
      SYNTAX_THEMES.map(([id]) => id),
      { error: 'Name a syntax theme Visor has.' },
    )
    .optional(),
});

const DirectoryQuerySchema = z.object({ folder: param('folder', 4096) });

const EditorTargetQuerySchema = z.object({
  folder: param('folder', 4096),
  path: optionalParam('path', 4096),
  line: optionalParam('line', 10),
});

const SearchQuerySchema = z.object({
  mode: z
    .enum(CODE_SEARCH_MODES, { error: 'Search files, or grep in plain, regex or fuzzy mode.' })
    .default('files'),
  folder: param('folder', 4096),
  q: optionalParam('q', 500),
  paths: optionalParam('paths', 1000),
  case: flag,
  word: flag,
  many: flag,
});

const BlameQuerySchema = z.object({
  line: param('line', 10).regex(/^[1-9]\d*$/, {
    error: 'Provide a line number, counting from one.',
  }),
  folder: param('folder', 4096),
  path: param('path', 4096),
});

// Two megabytes of text, with room for what JSON escapes.
export const MAX_SAVE_BYTES = 6 * 1024 * 1024;

const MAX_PATHS_BYTES = 64 * 1024;

const pathBody = jsonBody(CodePathSchema, {
  message: 'Provide a directory and a path.',
  limit: MAX_PATHS_BYTES,
});

const fileQuery = queryOf(FileQuerySchema);

// An svg can hold script. It doesn't run through an image tag, which is the only way Visor loads one,
// and this stops it if the address is ever opened as a page.
const IMAGE_POLICY = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";

const codeImage = async (code: Code, directory: string, path: string) => {
  const { type, bytes } = await code.image(directory, path);

  return new Response(bytes, {
    headers: {
      'Content-Security-Policy': IMAGE_POLICY,
      'Content-Type': type,
      'Cache-Control': 'private, no-cache',
    },
  });
};

// Nothing on the way holds a stream, and compressing this much text would take longer than sending
// it, so it goes as it is.
const largeFile = async (code: Code, directory: string, path: string) => {
  const file = await code.largeFile(directory, path);

  if (!(file instanceof ReadableStream)) return json(200, file);

  return new Response(file, {
    headers: {
      'Content-Type': 'application/json',
      'Content-Encoding': 'identity',
      'Cache-Control': 'no-store',
    },
  });
};

const editorTarget = async (
  code: Code,
  { folder: directory, path, line }: z.output<typeof EditorTargetQuerySchema>,
) => {
  if (path) await code.file(directory, path);
  else if (!(await code.folders()).some((item) => item.path === directory)) {
    throw invalid('Choose a project, repository or worktree.');
  }

  return resolveEditorTarget(directory, path, line);
};

type Elsewhere = () => Promise<CodeDirectory[]>;

const reads = (code: Code, elsewhere: Elsewhere) =>
  new Hono<ApiEnv>()
    .get(EDITOR_API_PATHS.folders, async (c) =>
      c.json((await Promise.all([code.folders(), elsewhere()])).flat()),
    )
    .get(EDITOR_API_PATHS.image, fileQuery, (c) => {
      const { folder: directory, path } = c.req.valid('query');

      return codeImage(code, directory, path);
    })
    .get(EDITOR_API_PATHS.largeFile, fileQuery, (c) => {
      const { folder: directory, path } = c.req.valid('query');

      return largeFile(code, directory, path);
    })
    .get(EDITOR_API_PATHS.editorTarget, queryOf(EditorTargetQuerySchema), async (c) =>
      c.json(await editorTarget(code, c.req.valid('query'))),
    )
    .get(EDITOR_API_PATHS.tree, queryOf(DirectoryQuerySchema), async (c) =>
      c.json(await code.tree(c.req.valid('query').folder)),
    )
    .get(EDITOR_API_PATHS.file, queryOf(FileReadQuerySchema), async (c) => {
      const { folder: directory, path, theme } = c.req.valid('query');

      return c.json(await withQuickColors(await code.file(directory, path), theme));
    })
    .get(EDITOR_API_PATHS.head, fileQuery, async (c) => {
      const { folder: directory, path } = c.req.valid('query');

      return c.json(await code.head(directory, path));
    })
    .get(EDITOR_API_PATHS.editorConfig, fileQuery, async (c) => {
      const { folder: directory, path } = c.req.valid('query');

      return c.json(await code.editorConfig(directory, path));
    })
    .get(EDITOR_API_PATHS.blame, queryOf(BlameQuerySchema), async (c) => {
      const { line, folder: directory, path } = c.req.valid('query');

      return c.json(await code.blame(directory, path, Number(line)));
    })
    .get(EDITOR_API_PATHS.search, queryOf(SearchQuerySchema), async (c) => {
      const search = c.req.valid('query');

      return c.json(
        await code.search(search.folder, search.q, search.mode, {
          matchCase: search.case !== undefined,
          wholeWord: search.word !== undefined,
          many: search.many !== undefined,
          paths: search.paths,
        }),
      );
    });

const contentChanges = (code: Code) =>
  new Hono<ApiEnv>()
    .post(
      EDITOR_API_PATHS.file,
      jsonBody(CodeSaveSchema, {
        message: 'Provide a directory, a path and the text to save.',
        limit: MAX_SAVE_BYTES,
      }),
      async (c) => {
        const { folder: directory, ...save } = c.req.valid('json');

        return c.json(await code.save(directory, save));
      },
    )
    .post(
      EDITOR_API_PATHS.lint,
      jsonBody(CodeLintSchema, {
        message: 'Provide a directory, a path and the text to lint.',
        limit: MAX_SAVE_BYTES,
      }),
      async (c) => {
        const { folder: directory, path, text } = c.req.valid('json');

        return c.json({ problems: await code.lint(directory, path, text) });
      },
    )
    .post(
      EDITOR_API_PATHS.replace,
      jsonBody(CodeReplaceSchema, {
        message: 'Provide a directory and, for each file, its path, revision and edits.',
        limit: MAX_SAVE_BYTES,
      }),
      async (c) => {
        const { folder: directory, files } = c.req.valid('json');

        return c.json({ files: await code.replace(directory, files) });
      },
    );

const entryChanges = (code: Code) =>
  new Hono<ApiEnv>()
    .post(EDITOR_API_PATHS.newFile, pathBody, async (c) => {
      const { folder: directory, path } = c.req.valid('json');

      return c.json(await code.create(directory, path));
    })
    .post(EDITOR_API_PATHS.newFolder, pathBody, async (c) => {
      const { folder: directory, path } = c.req.valid('json');

      await code.createDirectory(directory, path);

      return c.json({ ok: true });
    })
    .post(EDITOR_API_PATHS.duplicate, pathBody, async (c) => {
      const { folder: directory, path } = c.req.valid('json');

      return c.json({ path: await code.duplicate(directory, path) });
    })
    .post(
      EDITOR_API_PATHS.move,
      jsonBody(CodeMoveSchema, {
        message: 'Provide a directory, what to move and where to.',
        limit: MAX_PATHS_BYTES,
      }),
      async (c) => {
        const { folder: directory, from, to } = c.req.valid('json');

        await code.move(directory, from, to);

        return c.json({ ok: true });
      },
    )
    .post(EDITOR_API_PATHS.trash, pathBody, async (c) => {
      const { folder: directory, path } = c.req.valid('json');

      return c.json({ ok: true, ...(await code.trash(directory, path)) });
    })
    .post(EDITOR_API_PATHS.trashEmpty, pathBody, async (c) => {
      const { folder: directory, path } = c.req.valid('json');

      return c.json({ ok: true, ...(await code.trashEmpty(directory, path)) });
    })
    .post(
      EDITOR_API_PATHS.restore,
      jsonBody(CodeRestoreSchema, {
        message: 'Provide a directory, a path and what the Trash called it.',
        limit: MAX_PATHS_BYTES,
      }),
      async (c) => {
        const { folder: directory, path, restore } = c.req.valid('json');

        await code.restore(directory, path, restore);

        return c.json({ ok: true });
      },
    );

export const createCodeRoutes = (code: Code, elsewhere: Elsewhere) =>
  new Hono<ApiEnv>()
    .route('/', contentChanges(code))
    .route('/', entryChanges(code))
    .route('/', reads(code, elsewhere));
