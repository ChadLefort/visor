const backKeys = new Set(['h', 'left', 'q', 'escape']);

export const isBackKey = (key: string) => backKeys.has(key);
