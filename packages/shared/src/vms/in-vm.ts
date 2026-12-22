const ROOT = '/in-vm';

export const isInVm = (path: string) => path.startsWith(`${ROOT}/`);

export const inVm = (path: string) => (isInVm(path) ? path : `${ROOT}${path}`);

export const pathInVm = (path: string) => (isInVm(path) ? path.slice(ROOT.length) : path);

const FILES = 'file://';

export const fileUrisInVm = (text: string) => text.replaceAll(`${FILES}${ROOT}/`, `${FILES}/`);

export const fileUrisHere = (text: string) =>
  fileUrisInVm(text).replaceAll(`${FILES}/`, `${FILES}${ROOT}/`);
