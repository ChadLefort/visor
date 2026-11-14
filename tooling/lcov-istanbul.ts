import * as ts from 'typescript/ast';
import { API } from 'typescript/async';

type Position = { line: number; column: number };

type Range = { start: Position; end: Position };

type FunctionEntry = { name: string; line: number; decl: Range; loc: Range };

type FileCoverage = {
  path: string;
  statementMap: Record<string, Range>;
  fnMap: Record<string, FunctionEntry>;
  branchMap: Record<string, never>;
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, never>;
};

type CoverageMap = Record<string, FileCoverage>;

type LcovFunction = { line: number; hits: number };

type LcovFile = { path: string; lines: Map<number, number>; functions: Map<string, LcovFunction> };

// `FN:<line>,<name>`, or `FN:<line>,<end line>,<name>` from lcov 2.
const recordFunction = (file: LcovFile, record: string) => {
  const [line, ...rest] = record.split(',');

  if (rest.length > 1 && /^\d+$/.test(rest[0] ?? '')) rest.shift();

  const name = rest.join(',');

  if (Number.isInteger(Number(line)) && name)
    file.functions.set(name, { line: Number(line), hits: 0 });
};

// `FNDA:<hits>,<name>`, after its `FN` record.
const recordFunctionHits = (file: LcovFile, record: string) => {
  const [hits, ...name] = record.split(',');
  const recorded = file.functions.get(name.join(','));

  if (recorded && Number.isFinite(Number(hits))) recorded.hits = Number(hits);
};

const parseLcov = (lcov: string) => {
  const files: LcovFile[] = [];
  let current: LcovFile | undefined;

  for (const line of lcov.split('\n')) {
    if (line.startsWith('SF:')) {
      current = { path: line.slice(3), lines: new Map(), functions: new Map() };
      files.push(current);
      continue;
    }

    if (!current) continue;

    if (line.startsWith('FN:')) recordFunction(current, line.slice(3));
    else if (line.startsWith('FNDA:')) recordFunctionHits(current, line.slice(5));
    else if (line.startsWith('DA:')) {
      const [lineNumber, hits] = line.slice(3).split(',').map(Number);

      if (Number.isInteger(lineNumber) && Number.isFinite(hits)) {
        current.lines.set(lineNumber, hits);
      }
    }
  }

  return files;
};

const functionName = (node: ts.FunctionLikeDeclaration) => {
  if ('name' in node && node.name && ts.isIdentifier(node.name)) {
    return node.name.text;
  }

  if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
    return node.parent.name.text;
  }

  if (ts.isPropertyAssignment(node.parent) && ts.isIdentifier(node.parent.name)) {
    return node.parent.name.text;
  }

  return '(anonymous)';
};

// The parser picks TypeScript, TSX, JavaScript or JSX from the file's extension.
const functionsIn = async (api: API, path: string, source: string) => {
  await using retained = await api.createSourceFile(path, source);
  const file = retained.sourceFile;
  const functions: { name: string; start: Position; end: Position; body: Range }[] = [];

  const position = (offset: number) => {
    const { line, character } = file.getLineAndCharacterOfPosition(offset);

    return { line: line + 1, column: character };
  };

  const visit = (node: ts.Node) => {
    if (ts.isFunctionLikeDeclaration(node) && node.body) {
      functions.push({
        name: functionName(node),
        start: position(node.getStart(file)),
        end: position(node.getEnd()),
        body: { start: position(node.body.getStart(file)), end: position(node.body.getEnd()) },
      });
    }

    node.forEachChild(visit);
  };

  visit(file);

  return functions;
};

type SourceFunction = Awaited<ReturnType<typeof functionsIn>>[number];

const recordedCalls = (functions: Map<string, LcovFunction>, fn: SourceFunction) => {
  const named = functions.get(fn.name);

  if (named?.line === fn.start.line) return named.hits;

  for (const recorded of functions.values()) {
    if (recorded.line === fn.start.line) return recorded.hits;
  }
};

// The line a function starts on also runs when it's declared, so only the body's lines after it
// show a call. A function that fits on that one line can't be told apart, so it counts none.
const bodyCalls = (lines: Map<number, number>, fn: SourceFunction) => {
  let hits = 0;

  for (const [line, count] of lines) {
    if (line > fn.start.line && line >= fn.body.start.line && line <= fn.body.end.line) {
      hits = Math.max(hits, count);
    }
  }

  return hits;
};

// Each covered line becomes a statement. A function's count is its lcov call count when the
// report has one, which Bun's doesn't, else the most any line of its body ran, which is what
// Fallow's CRAP scores need.
export const toIstanbul = async (
  lcov: string,
  root: string,
  read: (path: string) => string | undefined,
) => {
  await using api = new API();

  const files = await Promise.all(
    parseLcov(lcov).map(async ({ path, lines, functions }) => {
      const source = read(path);

      if (source === undefined) return undefined;

      const absolute = `${root}/${path}`;
      const sourceLines = source.split('\n');

      const coverage: FileCoverage = {
        path: absolute,
        statementMap: {},
        fnMap: {},
        branchMap: {},
        s: {},
        f: {},
        b: {},
      };

      for (const [line, hits] of lines) {
        const id = String(line);

        coverage.statementMap[id] = {
          start: { line, column: 0 },
          end: { line, column: sourceLines[line - 1]?.length ?? 0 },
        };
        coverage.s[id] = hits;
      }

      (await functionsIn(api, absolute, source)).forEach((fn, index) => {
        const id = String(index);
        const range = { start: fn.start, end: fn.end };

        coverage.fnMap[id] = { name: fn.name, line: fn.start.line, decl: range, loc: range };
        coverage.f[id] = recordedCalls(functions, fn) ?? bodyCalls(lines, fn);
      });

      return coverage;
    }),
  );

  const map: CoverageMap = {};

  for (const coverage of files) if (coverage) map[coverage.path] = coverage;

  return map;
};
