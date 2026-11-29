export const passwordPrompt = (label: string): Promise<string> => {
  const input = process.stdin;

  if (!input.isTTY || !process.stdout.isTTY) {
    throw new Error(
      'A local TTY is required. Passwords are never accepted in arguments or environment variables.',
    );
  }

  process.stdout.write(label);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    let password = '';

    const finish = (error?: Error) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write('\n');

      if (error) reject(error);
      else resolve(password);
    };

    const onData = (data: Buffer) => {
      for (const character of data.toString('utf8')) {
        if (character === '\u0003' || character === '\u0004') {
          finish(new Error('Password entry cancelled.'));

          return;
        }

        if (character === '\r' || character === '\n') {
          finish();

          return;
        }

        if (character === '\u007f' || character === '\b') {
          password = Array.from(password).slice(0, -1).join('');
        } else if (!/\p{Cc}/u.test(character) && password.length < 129) password += character;
      }
    };

    input.on('data', onData);
  });
};
