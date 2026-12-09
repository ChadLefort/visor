import { fnv1a } from '../hashing/fnv1a';

export const signature = (text: string) => fnv1a(text).toString(36);
