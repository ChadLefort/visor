const FILES = import.meta.glob<string>('../media/recordings/*.mp4', {
  eager: true,
  query: '?url',
  import: 'default',
});

type Name = 'panes' | 'phone-needs' | 'phone-talk' | 'phone-diff';

export const recording = (name: Name, theme: string) => {
  const src = FILES[`../media/recordings/${name}-${theme}.mp4`];

  if (!src) throw new Error(`There is no recording of ${name} in ${theme}`);

  return src;
};
