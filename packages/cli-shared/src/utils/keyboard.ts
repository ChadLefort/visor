const backKeys = new Set(['h', 'q', 'escape']);

export const isBackKey = (key: string) => backKeys.has(key);
