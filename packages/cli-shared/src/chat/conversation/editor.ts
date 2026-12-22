export type Editor = {
  label: string;
  tip: string;
  placeholder: string;
  blank?: boolean;
  save: (text: string) => boolean;
};

export const GONE_EDITOR: Editor = {
  label: 'This is no longer proposed',
  tip: 'Copy what you need, then press Ctrl-C.',
  placeholder: '',
  save: () => false,
};
