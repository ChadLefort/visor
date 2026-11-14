import { readFileSync } from 'node:fs';

import {
  type Capability,
  RECOMMENDED_RULES,
  type Rule,
  RULES,
  TANSTACK_QUERY_RULES,
  TANSTACK_START_RULES,
} from 'oxlint-plugin-react-doctor';
import * as z from 'zod/mini';

const BunfigSchema = z.object({ lint: z.object({ rules: z.record(z.string(), z.unknown()) }) });

// Doctor rules bunfig.toml sets, left out here since a --rule would beat its overrides for some
// folders.
const configured = new Set(
  Object.keys(
    BunfigSchema.parse(
      Bun.TOML.parse(readFileSync(new URL('../bunfig.toml', import.meta.url), 'utf8')),
    ).lint.rules,
  ).filter((key) => key.startsWith('react-doctor/')),
);

type Target = {
  capabilities: Capability[];
  frameworks: string[];
  presets: Record<string, string | undefined>;
  /** Rules that don't fit this code even when its capabilities say they would. */
  skip?: (rule: Rule) => boolean;
};

const rulesFor = ({ capabilities, frameworks, presets, skip }: Target) => {
  const has = new Set(capabilities);

  const applicable = (rule: Rule) =>
    rule.defaultEnabled !== false &&
    !rule.minimumInkVersion &&
    (!rule.framework || frameworks.includes(rule.framework)) &&
    !skip?.(rule) &&
    (rule.requires ?? []).every((capability) => has.has(capability)) &&
    !(rule.disabledWhen ?? []).some((capability) => has.has(capability));

  return Object.fromEntries(
    RULES.flatMap((entry) => {
      const severity = presets[entry.key];

      return entry.source === 'react-doctor' &&
        !configured.has(entry.key) &&
        severity &&
        severity !== 'off' &&
        applicable(entry.rule)
        ? [[entry.key, severity]]
        : [];
    }),
  );
};

const REACT: Capability[] = ['react', 'react:19', 'react:19.2', 'typescript', 'react-compiler'];

/** The app's Doctor rules: React on TanStack Start with Vite, Tailwind and SSR. */
export const doctorRules = rulesFor({
  capabilities: [
    ...REACT,
    'tanstack-start',
    'tanstack-query',
    'vite',
    'tailwind',
    'tailwind:4',
    'ssr',
    'server-actions',
  ],
  frameworks: ['global', 'tanstack-start', 'tanstack-query'],
  presets: { ...RECOMMENDED_RULES, ...TANSTACK_START_RULES, ...TANSTACK_QUERY_RULES },
});

/** The CLI's: OpenTUI has no DOM, Fast Refresh, SSR, or Ink lifecycle. Its React rules still apply. */
export const cliDoctorRules = rulesFor({
  capabilities: REACT,
  frameworks: ['global'],
  presets: RECOMMENDED_RULES,
  skip: (rule) =>
    rule.category === 'Accessibility' ||
    rule.id === 'no-unknown-property' ||
    rule.id.startsWith('server-') ||
    rule.id.startsWith('client-'),
});
