type Setting = { section: string; key: string; value: string };

const withSetting = (conf: string, { section, key, value }: Setting) => {
  const setting = `${key}=${value}`;
  const heading = new RegExp(String.raw`^\s*\[${section}\]`, 'i');
  const sameKey = new RegExp(String.raw`^\s*${key}\s*=`, 'i');
  const end = conf.includes('\r\n') ? '\r\n' : '\n';
  const lines = conf.split(/\r?\n/);
  const start = lines.findIndex((line) => heading.test(line));

  if (start === -1) {
    const before = conf.trimEnd();

    return `${before}${before && end + end}[${section}]${end}${setting}${end}`;
  }

  const next = lines.findIndex((line, index) => index > start && /^\s*\[/.test(line));

  const kept = lines.filter(
    (line, index) => index <= start || (next !== -1 && index >= next) || !sameKey.test(line),
  );

  return kept.toSpliced(start + 1, 0, setting).join(end);
};

export const withDefaultUser = (conf: string, name: string) =>
  withSetting(conf, { section: 'user', key: 'default', value: name });

export const withMirroredNetworking = (conf: string) =>
  withSetting(conf, { section: 'wsl2', key: 'networkingMode', value: 'mirrored' });
