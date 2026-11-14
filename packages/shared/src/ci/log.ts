// `gh run view --log` prefixes every line with its job and step: "job\tstep\t<timestamp> text".

export type LogSection = { step: string; lines: string[] };

const PREFIX = /^[^\t]*\t([^\t]*)\t/;

// Each step's first line starts with a byte-order mark, and gh prints colors in caret form (^[[36;1m).
const clean = (line: string) => line.replace(/^\uFEFF/, '').replace(/\^\[\[[0-9;]*m/g, '');

/**
 * Splits a job log into consecutive per-step sections. Lines without a prefix join the current step.
 * A byte-order mark starts a new section, so adjacent steps with the same name stay apart.
 */
export const logSections = (text: string): LogSection[] => {
  const sections: LogSection[] = [];

  for (const line of text.replace(/\n$/, '').split('\n')) {
    const prefix = PREFIX.exec(line);
    const step = prefix?.[1] ?? sections.at(-1)?.step ?? '';
    const raw = prefix ? line.slice(prefix[0].length) : line;
    const current = sections.at(-1);

    if (current?.step === step && !(prefix && raw.startsWith('\uFEFF')))
      current.lines.push(clean(raw));
    else sections.push({ step, lines: [clean(raw)] });
  }

  return sections.filter((section) => section.lines.some((line) => line.trim()));
};

/**
 * Pairs each step with its log lines. GitHub's step names usually match the log's; anything the
 * steps don't name (a truncated or renamed section) follows as its own row.
 */
export const stepLogs = <T extends { name: string }>(steps: T[], text: string | undefined) => {
  const sections = text === undefined ? [] : logSections(text);
  const used = new Set<LogSection>();

  const paired = steps.map((step) => {
    const section = sections.find((item) => item.step === step.name && !used.has(item));

    if (section) used.add(section);

    return { step, lines: section?.lines };
  });

  const extra = sections
    .filter((section) => !used.has(section))
    .map((section) => ({ step: undefined, name: section.step || 'Log', lines: section.lines }));

  return { paired, extra };
};

const TIMESTAMP = /^\uFEFF?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)([\d:.]*Z)? ?/;
const MARKER = /^##\[(group|error|endgroup)\]/;

export const logLineParts = (line: string) => {
  const time = TIMESTAMP.exec(line);
  const timestamp = time?.[2] ? `${time[1]}${time[2]}` : undefined;
  const prefix = timestamp ? (time?.[0].length ?? 0) : 0;
  const marker = MARKER.exec(line.slice(prefix));

  return {
    seconds: time?.[1],
    timestamp,
    prefix,
    marker: marker?.[1],
    markerLength: marker?.[0].length ?? 0,
    startsGroup: line.includes('##[group]'),
  };
};
