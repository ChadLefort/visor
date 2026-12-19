// oxlint-disable-next-line visor/comments -- format must match pi's parseSkillBlock
// The text pi's `/skill:name` expands to, which pi reads back with its own parseSkillBlock.
export type SkillBlock = { name: string; location: string; body: string; request: string };

export const SKILL_COMMAND = 'skill:';

export const skillCommand = (name: string, request = '') => {
  const command = `/${SKILL_COMMAND}${name}`;

  return request ? `${command} ${request}` : command;
};

export const parseSkillCommand = (text: string) => {
  const trimmed = text.trim();

  if (!trimmed.startsWith(`/${SKILL_COMMAND}`)) return undefined;

  const [, name, request] =
    /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed.slice(SKILL_COMMAND.length + 1)) ?? [];

  return name ? { name, request: request?.trim() ?? '' } : undefined;
};

export const skillBlock = (
  skill: { name: string; filePath: string; baseDir: string },
  body: string,
  request = '',
) => {
  const block = `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>`;

  return request ? `${block}\n\n${request}` : block;
};

export const SKILL_BLOCK =
  /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]+))?$/;

export const parseSkillBlock = (text: string): SkillBlock | undefined => {
  const match = SKILL_BLOCK.exec(text);

  if (!match?.[1] || !match[2]) return undefined;

  return {
    name: match[1],
    location: match[2],
    body: match[3] ?? '',
    request: match[4]?.trim() ?? '',
  };
};
