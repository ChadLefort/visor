export const withDefaultUser = (conf: string, name: string) => {
  const setting = `default=${name}`;
  const lines = conf.split('\n');
  const start = lines.findIndex((line) => /^\s*\[user\]/.test(line));

  if (start === -1) {
    return `${conf.trimEnd()}${conf.trim() ? '\n\n' : ''}[user]\n${setting}\n`;
  }

  const next = lines.findIndex((line, index) => index > start && /^\s*\[/.test(line));

  const kept = lines.filter(
    (line, index) =>
      index <= start || (next !== -1 && index >= next) || !/^\s*default\s*=/.test(line),
  );

  return kept.toSpliced(start + 1, 0, setting).join('\n');
};
