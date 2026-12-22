import type { ReadSkill } from '@visor/shared/transcript/tool-presentation';
import { useEffect, useState } from 'react';
import type * as YamlModule from 'yaml';

type Yaml = typeof YamlModule;

let loaded: Yaml | undefined;
let loading: Promise<Yaml> | undefined;

const loadYaml = () => {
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

export const useSkillYaml = (needed: boolean) => {
  const [yaml, setYaml] = useState(loaded);

  useEffect(() => {
    if (!needed || yaml) {
      return undefined;
    }

    let current = true;

    loadYaml().then(
      (module) => {
        if (current) {
          setYaml(module);
        }
      },
      () => undefined,
    );

    return () => {
      current = false;
    };
  }, [needed, yaml]);

  return needed ? (yaml ?? loaded) : undefined;
};

// oxlint-disable-next-line visor/comments -- mirrors pi's skill loader rules
// Accepted the way pi's skill loader accepts one: a description is required, and a missing name is
// the folder's.
export const skillReader =
  ({ isMap, isScalar, parseDocument }: Yaml): ReadSkill =>
  (text, path) => {
    if (!text.startsWith('---\n') && !text.startsWith('---\r\n')) {
      return undefined;
    }

    const opening = text.indexOf('\n') + 1;
    const closing = /^---[\t ]*\r?$/m.exec(text.slice(opening, opening + 16_384));

    if (!closing) {
      return undefined;
    }

    const metadata = text.slice(opening, opening + closing.index);

    if (metadata.split('\n').length > 128) {
      return undefined;
    }

    try {
      const document = parseDocument(metadata, { schema: 'core', uniqueKeys: true, strict: true });

      if (document.errors.length || document.warnings.length || !isMap(document.contents)) {
        return undefined;
      }

      const name = document.get('name', true);
      const description = document.get('description', true);

      if (!isScalar(description) || typeof description.value !== 'string') return undefined;

      const summary = description.value.replaceAll(/\s+/g, ' ').trim();

      if (!summary) return undefined;

      const end = opening + closing.index + closing[0].length;

      return {
        name:
          (isScalar(name) && typeof name.value === 'string' && name.value) ||
          (path.split('/').at(-2) ?? ''),
        description: summary,
        body: text.slice(end).replace(/^\r?\n/, ''),
      };
    } catch {
      return undefined;
    }
  };
