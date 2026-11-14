/** A tool's reply as text: the transcript keeps it as its content blocks, JSON encoded. */
export const toolOutputText = (output: string) => {
  try {
    const blocks: unknown = JSON.parse(output);

    if (Array.isArray(blocks))
      return blocks
        .map((block: unknown) =>
          block && typeof block === 'object' && 'text' in block && typeof block.text === 'string'
            ? block.text
            : '',
        )
        .join('\n');
  } catch {
    // Plain text already.
  }

  return output;
};
