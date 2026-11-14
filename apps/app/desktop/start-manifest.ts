import * as ts from 'typescript/ast';
import { updateObjectLiteralExpression } from 'typescript/ast/factory';
import { API } from 'typescript/async';

const isFilePath = (property: ts.ObjectLiteralElementLike) =>
  ts.isPropertyAssignment(property) &&
  (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
  property.name.text === 'filePath';

const visit = (node: ts.Node): ts.Node =>
  ts.visitEachChild(
    ts.isObjectLiteralExpression(node)
      ? updateObjectLiteralExpression(
          node,
          node.properties.filter((property) => !isFilePath(property)),
        )
      : node,
    visit,
  );

// TanStack Start 1.171.55 serializes build-only route file paths into its runtime asset manifest.
export const stripRouteSourcePaths = async (code: string) => {
  await using api = new API();
  await using retained = await api.createSourceFile('manifest.js', code);

  return await api.printer.printFile(ts.visitNode(retained.sourceFile, visit, ts.isSourceFile));
};
