import { scopeColor } from '@visor/editor/code-view/highlights';
import { SYNTAX_THEMES } from '@visor/shared/appearance/themes';

// oxlint-disable-next-line visor/comments -- the names of Chromium's own CSS variables
/** Chromium's developer tools color code by the `--sys-color-token-*` variables named here. */
const TOKEN_SCOPES = {
  text: 'foreground',
  keyword: 'keyword',
  string: 'string',
  'string-special': 'string',
  comment: 'comment',
  number: 'number',
  atom: 'boolean',
  property: 'property',
  'property-special': 'property',
  type: 'type',
  definition: 'variable',
  variable: 'variable',
  'variable-special': 'variable.special',
  builtin: 'variable.builtin',
  tag: 'tag',
  attribute: 'attribute',
  'attribute-value': 'string',
  meta: 'tag.doctype',
  deleted: 'diff.minus',
  inserted: 'diff.plus',
  'pseudo-element': 'selector.pseudo',
};

const tokensOf = async (id: (typeof SYNTAX_THEMES)[number][0]) =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(TOKEN_SCOPES).map(
        async ([token, scope]) => [token, await scopeColor(id, scope)] as const,
      ),
    ),
  );

export const syntaxThemes = async () =>
  Promise.all(
    SYNTAX_THEMES.map(async ([id, name, scheme]) => ({
      id,
      name,
      scheme,
      tokens: await tokensOf(id),
    })),
  );
