import * as z from 'zod/mini';

const FindingSchema = z.object({
  path: z.string(),
  line: z.number(),
  export_name: z.string(),
  is_type_only: z.boolean(),
});

const ReportSchema = z.object({
  unused_exports: z.array(FindingSchema),
  unused_types: z.array(FindingSchema),
});

type Finding = z.infer<typeof FindingSchema>;

const findings = (report: string) => {
  const { unused_exports, unused_types } = ReportSchema.parse(JSON.parse(report));

  return [...unused_exports, ...unused_types];
};

const name = ({ path, export_name, is_type_only }: Finding) =>
  `${path}:${export_name}:${is_type_only}`;

// oxlint-disable-next-line visor/comments -- what the two Fallow reports leave out is Fallow's behavior
// Production mode leaves out tests, fixtures, stories and benches (and what `production.ignore` in
// .fallowrc.jsonc adds), so an export unused there that the whole project uses is one only they
// import. Without `--include-entry-exports`, Fallow takes every export of a file a package's
// `exports` map lists for used.
export const testOnlyExports = (production: string, whole: string) => {
  const unused = new Set(findings(whole).map(name));

  return findings(production)
    .filter((finding) => !unused.has(name(finding)))
    .toSorted((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
};

export const formatTestOnlyExports = (exports: readonly Finding[]) =>
  [
    `${exports.length} ${exports.length === 1 ? 'export is' : 'exports are'} used only by tests, fixtures, stories or benches:`,
    ...exports.map(({ path, line, export_name }) => `  ${path}:${line}  ${export_name}`),
    "  Production code doesn't need them exported. Drop the export and test the module through what",
    '  production code calls, or move what only tests need into a .fixture.ts beside them.',
    ...(exports.some(({ is_type_only }) => is_type_only)
      ? [
          '  A type nothing else imports is listed because an export above names it, and goes with it.',
        ]
      : []),
    '  Visors built outside this repository import the names in ignoreExports in .fallowrc.jsonc,',
    '  which keeps them.',
  ].join('\n');
