const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/7yMK/gAAAABJRU5ErkJggg==';

export const TAB_TEXTS: Record<string, string> = {
  'src/a.ts': 'const a = 1;\n',
  'src/b.ts': 'const b = 2;\n',
  'src/crlf.ts': 'const c = 3;\r\nconst d = 4;\r\n',
  'README.md':
    '# Hello\n\nSome **bold** words and [a link](src/b.ts).\n\n![photo](/etc/photo.png)\n',
  'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>\n',
  'logo.png': '',
};

export const SPLIT_TEXTS: Record<string, string> = {
  'src/a.ts': 'const one = 1;\nconst two = 2;\nconst three = 3;\n',
  'src/b.ts': 'const b = 2;\n',
  'src/a.test.ts': `describe('adding', () => {\n  it("it's right", () => {\n    check();\n  });\n});\n`,
  'package.json': '{"scripts":{"build":"vite build","a b":"echo"}}',
  'bun.lock': '',
  Makefile: 'all:\n\techo all\n',
  'README.md': '# Hello\n',
  'src/page.html': '<a>text</a> tail\n',
  'src/calls.ts': 'run(first);\n',
};

type Save = { path: string; text: string; revision?: string };

export const codeBackend = (texts: Record<string, string>) => {
  const saves: Save[] = [];
  const gone = new Set<string>();
  const conflict = new Set<string>();
  const disk = new Map<string, { text: string; revision: string }>();

  const save = async (request: Request) => {
    const body = (await request.json()) as Save;

    saves.push(body);

    if (conflict.has(body.path)) {
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });
    }

    const saved = { text: body.text, revision: `saved${saves.length}` };

    disk.set(body.path, saved);

    return Response.json({ path: body.path, size: body.text.length, ...saved });
  };

  const read = (path: string) => {
    if (gone.has(path)) {
      return Response.json(
        {
          error: 'That file is not in this directory, or Git ignores it.',
          code: 'invalid-request',
        },
        { status: 400 },
      );
    }

    const original = { text: texts[path] ?? '', revision: `r-${path}` };

    const file = conflict.has(path)
      ? { ...original, revision: 'r-disk' }
      : (disk.get(path) ?? original);

    return Response.json({ path, size: 1, ...file });
  };

  const handleRequest = (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/file') {
      return request.method === 'POST' ? save(request) : read(searchParams.get('path') ?? '');
    }

    if (pathname === '/api/code/tree') {
      return Response.json({
        files: Object.keys(texts)
          .filter((path) => !gone.has(path))
          .map((path) => ({ path })),
        truncated: false,
      });
    }

    if (pathname === '/api/code/head') return Response.json({ unavailable: 'Not in HEAD' });

    if (pathname === '/api/code/image') {
      return new Response(Buffer.from(PIXEL, 'base64'), {
        headers: { 'content-type': 'image/png' },
      });
    }

    return undefined;
  };

  return { saves, gone, conflict, handleRequest };
};
