export const withVmFolder = async <T>(folder: string | undefined, work: () => Promise<T>) => {
  const before = process.env.VISOR_VM_FOLDER;

  const set = (value: string | undefined) => {
    if (value === undefined) delete process.env.VISOR_VM_FOLDER;
    else process.env.VISOR_VM_FOLDER = value;
  };

  set(folder);

  try {
    return await work();
  } finally {
    set(before);
  }
};
