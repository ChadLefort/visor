export const objectKeys = <T extends object>(value: T) => {
  const keys: Extract<keyof T, string>[] = [];

  for (const key in value) {
    if (Object.hasOwn(value, key)) {
      keys.push(key);
    }
  }

  return keys;
};

export const ownKey = <T extends object>(value: T, key: string) =>
  objectKeys(value).find((candidate) => candidate === key);

export const mirrorKeys = <T extends object>(value: T) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries can't return a mapped type, and every key comes from objectKeys of this value.
  Object.fromEntries(objectKeys(value).map((key) => [key, key])) as {
    [Key in Extract<keyof T, string>]: Key;
  };

export const pluck = <T extends Record<string, object>, P extends keyof T[keyof T]>(
  value: T,
  property: P,
) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.fromEntries can't return a mapped type, and every key comes from objectKeys of this value.
  Object.fromEntries<T[keyof T][P]>(
    objectKeys(value).map((key) => [key, value[key][property]]),
  ) as {
    [Key in keyof T]: T[Key][P];
  };
