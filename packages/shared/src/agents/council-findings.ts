// A council reviewer's findings, read leniently from Pi's review format:
// `- [ ] **Critical** `file:line` What's wrong and the fix. (Source: Worker 1)`, its sentences
// sometimes wrapped onto indented lines. Whatever doesn't read as a finding stays Markdown.

export type Finding = {
  index: number;
  severity: string;
  path?: string;
  text: string;
  source?: string;
};

export type ReportBlock =
  | { kind: 'markdown'; at: number; text: string }
  | { kind: 'findings'; at: number; findings: Finding[] };

// A tick box marks a finding whatever its severity; without one, only a severity's own word does,
// so a bold lead-in like **Strengths** stays Markdown.
const TICKED = /^\s*[-*]\s+\[[ xX]\]\s+\*\*([^*]+?)\*\*:?\s*(?!\s)(.*)$/;

const SEVERE =
  /^\s*[-*]\s+\*\*((?:critical|important|major|minor|high|medium|low|nit)[^*]*?)\*\*:?\s*(?!\s)(.*)$/i;

const findingStart = (line = '') => TICKED.exec(line) ?? SEVERE.exec(line);
const PATH = /^`([^`]+)`\s*/;
const SOURCE = /\(Source:([^)]+)$/i;

const sourceIn = (text: string) => {
  const closed = /\)\s*\.?$/.exec(text)?.index ?? 0;
  const from = text.lastIndexOf(')', closed - 1) + 1;
  const found = SOURCE.exec(text.slice(from, closed));

  return found?.[1] ? { at: from + found.index, name: found[1].trim() } : undefined;
};

const finding = (index: number, severity: string, body: string): Finding => {
  const path = PATH.exec(body);
  const rest = path ? body.slice(path[0].length) : body;
  const source = sourceIn(rest);
  const text = source ? rest.slice(0, source.at) : rest;

  return {
    index,
    severity: severity.trim(),
    ...(path?.[1] ? { path: path[1] } : {}),
    text: text.trim(),
    ...(source ? { source: source.name } : {}),
  };
};

const findingLines = (lines: readonly string[], from: number) => {
  let end = from + 1;

  while (end < lines.length && /^\s+\S/.test(lines[end] ?? '') && !findingStart(lines[end])) {
    end += 1;
  }

  return end;
};

export const parseReport = (text: string): ReportBlock[] => {
  const blocks: ReportBlock[] = [];
  const lines = text.split('\n');
  let markdown: string[] = [];
  let count = 0;

  const flush = () => {
    if (markdown.join('').trim()) {
      blocks.push({ kind: 'markdown', at: blocks.length, text: markdown.join('\n') });
    }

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

export const reportFindings = (blocks: readonly ReportBlock[]) =>
  blocks.flatMap((block) => (block.kind === 'findings' ? block.findings : []));

export type Tone = 'danger' | 'warning' | 'muted';

export const severityTone = (severity: string): Tone => {
  const word = severity.toLowerCase();

  if (word.startsWith('critical')) return 'danger';

  return word.startsWith('important') ? 'warning' : 'muted';
};

export const fixMessage = (council: string, findings: readonly Finding[]) =>
  [
    `Fix these findings from the ${council} council:`,
    '',
    ...findings.map(
      ({ severity, path, text, source }) =>
        `- **${severity}** ${path ? `\`${path}\` ` : ''}${text}${source ? ` (Source: ${source})` : ''}`,
    ),
  ].join('\n');
