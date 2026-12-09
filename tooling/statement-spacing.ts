import { lstat, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import * as ts from 'typescript/ast';
import { API } from 'typescript/async';

import { addRuleSpacing } from './css-spacing';
import { checkoutFiles, git, ROOT, stagedFiles } from './repo';

const parse = async (api: API, text: string, fileName: string) => {
  await using retained = await api.createSourceFile(fileName, text);

  return retained.sourceFile;
};

const tokens = (source: ts.SourceFile) => {
  const result: string[] = [];

  const visit = (node: ts.Node) => {
    if (node.kind >= ts.SyntaxKind.FirstToken && node.kind <= ts.SyntaxKind.LastToken) {
      result.push(`${node.kind}:${node.getText(source)}`);

      return;
    }

    node.getChildren(source).forEach(visit);
  };

  visit(source);

  return result;
};

const isControlFlow = (statement: ts.Statement) =>
  ts.isIfStatement(statement) ||
  ts.isSwitchStatement(statement) ||
  ts.isForStatement(statement) ||
  ts.isForInStatement(statement) ||
  ts.isForOfStatement(statement) ||
  ts.isWhileStatement(statement) ||
  ts.isDoStatement(statement) ||
  ts.isTryStatement(statement);

const isConst = (statement: ts.Statement) =>
  ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;

const isMultilineConst = (statement: ts.Statement) => {
  if (!isConst(statement)) return false;

  const source = statement.getSourceFile();

  return (
    source.getLineAndCharacterOfPosition(statement.getStart(source)).line !==
    source.getLineAndCharacterOfPosition(statement.end).line
  );
};

const needsSpacing = (previous: ts.Statement, current: ts.Statement) => {
  if (ts.isExpressionStatement(previous) && ts.isStringLiteral(previous.expression)) {
    return false;
  }

  return (
    ts.isTypeAliasDeclaration(previous) ||
    ts.isInterfaceDeclaration(previous) ||
    isMultilineConst(previous) ||
    isMultilineConst(current) ||
    (isConst(current) && !ts.isVariableStatement(previous)) ||
    (ts.isVariableStatement(previous) && !ts.isVariableStatement(current)) ||
    isControlFlow(previous) ||
    isControlFlow(current) ||
    ts.isReturnStatement(current)
  );
};

const insertionPoint = (text: string, previous: ts.Statement, current: ts.Statement) => {
  const start = current.getStart();
  const lineStart = (position: number) => text.lastIndexOf('\n', position - 1) + 1;
  const scanner = ts.createScanner(false, undefined, text, previous.end, start - previous.end);

  const currentLine = lineStart(start);
  let boundary = text.slice(currentLine, start).trim() === '' ? currentLine : undefined;

  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFile; kind = scanner.scan()) {
    if (
      (kind === ts.SyntaxKind.SingleLineCommentTrivia ||
        kind === ts.SyntaxKind.MultiLineCommentTrivia) &&
      text.slice(lineStart(scanner.getTokenStart()), scanner.getTokenStart()).trim() === ''
    ) {
      boundary = lineStart(scanner.getTokenStart());
      break;
    }
  }

  if (boundary === undefined || boundary <= previous.end) {
    return undefined;
  }

  const before = text.slice(lineStart(boundary - 1), boundary).trim();

  return before === '' ? undefined : boundary;
};

export const addStatementSpacing = async (api: API, text: string, fileName = 'source.ts') => {
  const source = await parse(api, text, fileName);
  const positions = new Set<number>();

  const visit = (node: ts.Node) => {
    const statements =
      ts.isSourceFile(node) || ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)
        ? node.statements
        : undefined;

    if (statements) {
      for (let index = 1; index < statements.length; index += 1) {
        const previous = statements[index - 1];
        const current = statements[index];

        if (previous && current && needsSpacing(previous, current)) {
          const position = insertionPoint(text, previous, current);

          if (position !== undefined) positions.add(position);
        }
      }
    }

    node.forEachChild(visit);
  };

  visit(source);

  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  let result = text;

  for (const position of [...positions].sort((left, right) => right - left)) {
    result = result.slice(0, position) + newline + result.slice(position);
  }

  if (result === text) return result;

  if (!Bun.deepEquals(tokens(source), tokens(await parse(api, result, fileName)))) {
    throw new Error(`Statement spacing changed syntax tokens in ${fileName}`);
  }

  return result;
};

const isStylesheet = (name: string) => name.endsWith('.css');

const isSource = (name: string) =>
  isStylesheet(name) || (/\.tsx?$/.test(name) && !/\.gen\.tsx?$/.test(name));

const spaceText = (api: API, text: string, fileName: string) =>
  isStylesheet(fileName) ? addRuleSpacing(text) : addStatementSpacing(api, text, fileName);

const gitOutput = (root: string, args: string[]) => {
  const output = git(root, args);

  if (output === undefined) throw new Error(`git ${args.join(' ')} failed`);

  return output;
};

export const collectSpacingFiles = async (root: string) => {
  const files = checkoutFiles(root)
    .filter(isSource)
    .map((file) => join(root, file));

  // oxlint-disable-next-line visor/comments -- git ls-files lists symlinks too
  // Leaves out symlinks, which the checkout's list names too.
  const regular = await Promise.all(files.map(async (file) => (await lstat(file)).isFile()));

  return files.filter((_, index) => regular[index]).sort();
};

const spaceFile = async (api: API, file: string, mode: '--check' | '--write') => {
  const before = await readFile(file, 'utf8');
  const after = await spaceText(api, before, file);

  if (before === after) return false;

  if ((await spaceText(api, after, file)) !== after) {
    throw new Error(`Statement spacing is not idempotent in ${file}`);
  }

  if (mode === '--write') {
    if ((await readFile(file, 'utf8')) !== before) {
      throw new Error(`File changed during statement spacing: ${file}`);
    }

    await writeFile(file, after);
  }

  return true;
};

export const runStatementSpacing = async (
  root: string,
  mode: '--check' | '--write',
  excluded: string[] = [],
) => {
  const files = (await collectSpacingFiles(root)).filter(
    (file) => !excluded.includes(relative(root, file)),
  );

  await using api = new API({ cwd: root });
  // The parser runs in its own process, so files are spaced together rather than one at a time.
  const spaced = await Promise.all(files.map((file) => spaceFile(api, file, mode)));

  return files.filter((_, index) => spaced[index]).map((file) => relative(root, file));
};

/**
 * Spaces only what's about to be committed, like `bun fmt --staged`: each staged file in scope is
 * fixed and staged again. One that also has unstaged changes is checked as staged and not written,
 * since staging it again would commit the rest.
 */
export const runStagedSpacing = async (root: string, excluded: string[] = []) => {
  const inScope = new Set((await collectSpacingFiles(root)).map((file) => relative(root, file)));
  const fixed: string[] = [];
  const blocked: string[] = [];

  const { whole, partial } = stagedFiles(
    root,
    (path) => inScope.has(path) && !excluded.includes(path),
  );

  await using api = new API({ cwd: root });

  for (const path of whole) {
    const before = await readFile(join(root, path), 'utf8');
    const after = await spaceText(api, before, join(root, path));

    if (before === after) continue;

    await writeFile(join(root, path), after);
    fixed.push(path);
  }

  for (const path of partial) {
    const before = gitOutput(root, ['show', `:${path}`]);

    if ((await spaceText(api, before, join(root, path))) !== before) blocked.push(path);
  }

  if (fixed.length > 0) gitOutput(root, ['add', '--', ...fixed]);

  return { fixed, blocked };
};

const USAGE = 'Usage: statement-spacing.ts --check|--write|--staged [--exclude relative/path.ts]';

const runStagedCommand = async (root: string, excluded: string[]) => {
  const { fixed, blocked } = await runStagedSpacing(root, excluded);

  for (const path of fixed) console.log(path);

  for (const path of blocked) {
    console.error(
      `${path} needs statement spacing but has unstaged changes; spacing it would commit them.`,
    );
  }

  console.log(`Spaced ${fixed.length} staged files.`);

  if (blocked.length > 0) process.exitCode = 2;
};

const runSpacingCommand = async (root: string, mode: '--check' | '--write', excluded: string[]) => {
  const changed = await runStatementSpacing(root, mode, excluded);

  console.log(changed.join('\n'));
  console.log(
    `${changed.length} files ${mode === '--write' ? 'updated' : 'need statement spacing'}.`,
  );

  if (mode === '--check' && changed.length > 0) process.exitCode = 1;
};

if (import.meta.main) {
  const [mode, ...args] = process.argv.slice(2);
  const excluded: string[] = [];

  for (let index = 0; index < args.length; index += 2) {
    const path = args[index + 1];

    if (args[index] !== '--exclude' || !path) {
      throw new Error(USAGE);
    }

    excluded.push(path);
  }

  if (mode === '--staged') {
    await runStagedCommand(ROOT, excluded);
  } else {
    if (mode !== '--check' && mode !== '--write') throw new Error(USAGE);

    await runSpacingCommand(ROOT, mode, excluded);
  }
}
