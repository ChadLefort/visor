import { useEffect, useState } from 'react';

export type Yaml = typeof import('yaml');

let loaded: Yaml | undefined;
let loading: Promise<Yaml> | undefined;

// Only a read SKILL.md's front matter needs YAML, so it loads when the first one shows.
export const loadYaml = () => {
  loading ??= import('yaml').then(
    (yaml) => {
      loaded = yaml;

      return yaml;
    },
    (error: unknown) => {
      loading = undefined;

      throw error;
    },
  );

  return loading;
};

/**
 * YAML for a tool that may be a SKILL.md read. Until it's here the read shows as a plain one, so a
 * row never holds the conversation back.
 */
export const useSkillYaml = (needed: boolean) => {
  const [yaml, setYaml] = useState(loaded);

  useEffect(() => {
    if (!needed || yaml) return undefined;

    let current = true;

    loadYaml().then(
      (module) => {
        if (current) setYaml(module);
      },
      () => undefined,
    );

    return () => {
      current = false;
    };
  }, [needed, yaml]);

  return needed ? (yaml ?? loaded) : undefined;
};

export const skillDocument = (text: string, { isMap, isScalar, parseDocument }: Yaml) => {
  if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) return undefined;

  const opening = text.indexOf('\n') + 1;
  const closing = /^---[\t ]*\r?$/m.exec(text.slice(opening, opening + 16_384));

  if (!closing) return undefined;

  const metadata = text.slice(opening, opening + closing.index);

  if (metadata.split('\n').length > 128) return undefined;

  try {
    const document = parseDocument(metadata, { schema: 'core', uniqueKeys: true, strict: true });

    if (document.errors.length || document.warnings.length || !isMap(document.contents))
      return undefined;

    const name = document.get('name', true);
    const description = document.get('description', true);

    if (
      !isScalar(name) ||
      typeof name.value !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(name.value)
    )
      return undefined;

    if (
      description !== undefined &&
      (!isScalar(description) ||
        typeof description.value !== 'string' ||
        description.value.length > 4096)
    )
      return undefined;

    const end = opening + closing.index + closing[0].length;

    return {
      name: name.value,
      description:
        isScalar(description) && typeof description.value === 'string'
          ? description.value.replace(/\s+/g, ' ').trim()
          : '',
      body: text.slice(end).replace(/^\r?\n/, ''),
    };
  } catch {
    return undefined;
  }
};

/** A `/skill:name` message the backend expanded, as Visor sends it: the skill, then the request. */
export const skillInvocation = (text: string) => {
  const match =
    /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]*))?$/.exec(
      text,
    );

  if (!match?.[1] || !match[2]) return undefined;

  return {
    name: match[1],
    location: match[2],
    body: match[3] ?? '',
    request: match[4]?.trim() ?? '',
  };
};
