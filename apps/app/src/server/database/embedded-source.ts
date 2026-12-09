export const embeddedSource = (tags: string[]) => {
  const name = (tag: string) => `migration${tag.slice(0, 4)}`;

  const imports = tags.map(
    (tag) => `import ${name(tag)} from './${tag}.sql' with { type: 'text' };`,
  );

  const entries = tags.map((tag) => `  ['${tag}', ${name(tag)}],`);

  return `// Written by \`bun run db:generate\` from meta/_journal.json; don't edit it.
${imports.join('\n')}

export const migrationFiles = new Map<string, string>([
${entries.join('\n')}
]);
`;
};
