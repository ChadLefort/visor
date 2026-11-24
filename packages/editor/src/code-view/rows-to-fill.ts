/** How many rows of this height fill the window, so a skeleton fills its pane however tall it is. */
export const rowsToFill = (height: number) => Math.ceil((globalThis.innerHeight || 900) / height);
