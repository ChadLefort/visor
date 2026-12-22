export const shownDateTime = (local: string) => local.replace('T', ' ');

export const typedDateTime = (text: string) => text.trim().replace(/\s+/, 'T');
