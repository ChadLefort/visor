export const plainText = (markdown: string) =>
  markdown
    .replaceAll(/```[\s\S]*?(```|$)/g, ' ')
    .replaceAll(/`([^`]*)`/g, '$1')
    .replaceAll(/^\s{0,3}(#{1,6}|[-*+]|\d+\.)\s+/gm, '')
    .replaceAll(/(\*\*|__)(.+?)\1/g, '$2')
    .replaceAll(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replaceAll(/\s+/g, ' ')
    .trim();
