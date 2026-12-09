import * as ts from 'typescript/ast';
import type { API } from 'typescript/async';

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
