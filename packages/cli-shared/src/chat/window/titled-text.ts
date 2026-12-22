export const titledText = (title: string, body: string) => `${title}\n${body}`;

export const splitTitle = (text: string) => {
  const [title = '', ...body] = text.trim().split('\n');

  return { title: title.trim(), body: body.join('\n').trim() };
};
