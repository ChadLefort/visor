const COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/;
const STRING = /"(?:\\[\s\S]|[^"\\\n])*["\n]?|'(?:\\[\s\S]|[^'\\\n])*['\n]?/;
const RULE_END = /\}[^\S\n]*?(\r?\n)(?=[^\S\n]*[^\s}])/;

const SPACED = new RegExp([COMMENT, STRING, RULE_END].map(({ source }) => source).join('|'), 'g');

// oxlint-disable-next-line visor/comments -- replaceAll writes an empty string for a group that matched nothing
export const addRuleSpacing = (text: string) => text.replaceAll(SPACED, '$&$1');
