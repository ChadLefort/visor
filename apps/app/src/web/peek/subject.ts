export const PEEK = 'data-peek';

const KINDS = ['chat', 'pull', 'issue', 'project'] as const;

type PeekKind = (typeof KINDS)[number];

export const peeks = (kind: PeekKind, id: string) => ({ [PEEK]: `${kind}:${id}` });

export const readSubject = (subject: string) => {
  const kind = KINDS.find((name) => subject.startsWith(`${name}:`));

  return kind && { kind, id: subject.slice(kind.length + 1) };
};
