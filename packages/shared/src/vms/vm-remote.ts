export const LIST_REMOTES = ['config', '--get-regexp', String.raw`^remote\..*\.url$`];

export const vmRemoteIn = (listed: string, vm: string) =>
  listed
    .split('\n')
    .map((line) => line.split(' '))
    .find(([, url]) => url?.startsWith(`${vm}:`))?.[0]
    ?.slice('remote.'.length, -'.url'.length);
