// A council reviewer's findings, read leniently from Pi's review format:
// `- [ ] **Critical** `file:line` What's wrong and the fix. (Source: Worker 1)`, its sentences
// sometimes wrapped onto indented lines. Whatever doesn't read as a finding stays Markdown.

export type Finding = {
  /** Its place in the whole report, from 0, which ticks it. */
  index: number;
  /** As written, like "Critical" or "Important". */
  severity: string;
  path?: string;
  text: string;
  /** Which worker found it, like "Worker 1" or "Multiple". */
  source?: string;
};

/** `at` is its place among the blocks, which never move, so it keys them. */
export type ReportBlock =
  | { kind: 'markdown'; at: number; text: string }
  | { kind: 'findings'; at: number; findings: Finding[] };

// A tick box marks a finding whatever its severity; without one, only a severity's own word does,
// so a bold lead-in like **Strengths** stays Markdown.
const TICKED = /^\s*[-*]\s+\[[ xX]\]\s+\*\*([^*]+?)\*\*:?\s*(.*)$/;

const SEVERE =
  /^\s*[-*]\s+\*\*((?:critical|important|major|minor|high|medium|low|nit)[^*]*?)\*\*:?\s*(.*)$/i;

const findingStart = (line = '') => TICKED.exec(line) ?? SEVERE.exec(line);
const PATH = /^`([^`]+)`\s*/;
const SOURCE = /\s*\(Source:\s*([^)]+)\)\s*\.?\s*$/i;

/** A finding's words after its severity: its path first, then the text, then its source. */
const finding = (index: number, severity: string, body: string): Finding => {
  const path = PATH.exec(body);
  const rest = path ? body.slice(path[0].length) : body;
  const source = SOURCE.exec(rest);
  const text = source ? rest.slice(0, source.index) : rest;

  return {
    index,
    severity: severity.trim(),
    ...(path?.[1] ? { path: path[1] } : {}),
    text: text.trim(),
    ...(source?.[1] ? { source: source[1].trim() } : {}),
  };
};

// A finding's own lines: its first, then any indented ones that carry its sentences on.
const findingLines = (lines: readonly string[], from: number) => {
  let end = from + 1;

  while (end < lines.length && /^\s+\S/.test(lines[end] ?? '') && !findingStart(lines[end]))
    end += 1;

  return end;
};

/** The report in order: Markdown, with runs of findings pulled out as lists of their own. */
export const parseReport = (text: string): ReportBlock[] => {
  const blocks: ReportBlock[] = [];
  const lines = text.split('\n');
  let markdown: string[] = [];
  let count = 0;

  const flush = () => {
    if (markdown.join('').trim())
      blocks.push({ kind: 'markdown', at: blocks.length, text: markdown.join('\n') });

    markdown = [];
  };

  for (let line = 0; line < lines.length;) {
    const start = findingStart(lines[line]);

    if (!start) {
      markdown.push(lines[line] ?? '');
      line += 1;
      continue;
    }

    const end = findingLines(lines, line);
    const parts = [start[2] ?? '', ...lines.slice(line + 1, end)].map((part) => part.trim());
    const item = finding(count, start[1] ?? '', parts.filter(Boolean).join(' '));

    // Only blank lines since the last finding keep this one in its list.
    flush();
    count += 1;
    line = end;

    const last = blocks.at(-1);

    if (last?.kind === 'findings') last.findings.push(item);
    else blocks.push({ kind: 'findings', at: blocks.length, findings: [item] });
  }

  flush();

  return blocks;
};

/** Every finding in the report, in order. */
export const reportFindings = (blocks: readonly ReportBlock[]) =>
  blocks.flatMap((block) => (block.kind === 'findings' ? block.findings : []));

export type Tone = 'danger' | 'warning' | 'muted';

/** Critical reads as danger, Important as a warning, and the rest quietly. */
export const severityTone = (severity: string): Tone => {
  const word = severity.toLowerCase();

  if (word.startsWith('critical')) return 'danger';

  return word.startsWith('important') ? 'warning' : 'muted';
};

/** What Fix puts in the composer: the ask, then each ticked finding as the reviewer wrote it. */
export const fixMessage = (council: string, findings: readonly Finding[]) =>
  [
    `Fix these findings from the ${council} council:`,
    '',
    ...findings.map(
      ({ severity, path, text, source }) =>
        `- **${severity}** ${path ? `\`${path}\` ` : ''}${text}${source ? ` (Source: ${source})` : ''}`,
    ),
  ].join('\n');
