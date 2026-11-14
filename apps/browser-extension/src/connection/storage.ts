export const createStorageWriter = () => {
  let writes = Promise.resolve();

  return (operation: () => Promise<void>) => {
    const result = writes.then(operation);

    writes = result.then(
      () => {},
      () => {},
    );

    return result;
  };
};
