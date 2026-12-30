type CodeFile = { text: string; highlight?: object };

type CodeBackendOptions = {
  files: string[];
  file: (path: string, search: URLSearchParams) => CodeFile | Promise<CodeFile>;
  held?: Promise<void>;
};

export const codeBackend =
  ({ files, file, held }: CodeBackendOptions) =>
  async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/folders') {
      await held;

      return Response.json([
        {
          path: '/repo/test-chambers',
          name: 'test-chambers',
          detail: 'Project',
          terminal: 'code-0123456789abcdef',
        },
      ]);
    }

    if (pathname === '/api/code/tree') {
      await held;

      return Response.json({ files: files.map((path) => ({ path })), truncated: false });
    }

    if (pathname === '/api/code/file') {
      const path = searchParams.get('path') ?? '';
      const answer = await file(path, searchParams);

      return Response.json({ path, size: answer.text.length, revision: `r-${path}`, ...answer });
    }

    return undefined;
  };
