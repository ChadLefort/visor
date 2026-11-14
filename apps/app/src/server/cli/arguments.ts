import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

type StrictArguments<T extends ParseArgsOptionsConfig> = {
  args: string[];
  options: T;
  /** The message for a missing, repeated or malformed value. */
  invalid: string;
  /** The message for an option this command doesn't take. */
  unknown?: string;
  positionals?: boolean;
  /** The error class the command reports to the owner. */
  error?: new (message: string) => Error;
};

const unknownOption = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION';

/** `util.parseArgs` in strict mode, also refusing a repeated option or an empty or control-character value. */
export const strictArguments = <T extends ParseArgsOptionsConfig>({
  args,
  options,
  invalid,
  unknown = invalid,
  positionals = false,
  error: Failure = Error,
}: StrictArguments<T>) => {
  const parse = () => {
    try {
      return parseArgs({
        args,
        options,
        strict: true,
        allowPositionals: positionals,
        tokens: true,
      });
    } catch (error) {
      throw new Failure(unknownOption(error) ? unknown : invalid);
    }
  };

  const parsed = parse();
  const names = parsed.tokens.flatMap((token) => (token.kind === 'option' ? [token.name] : []));

  const values = [
    ...Object.values(parsed.values).filter((value) => typeof value === 'string'),
    ...parsed.positionals,
  ];

  if (
    new Set(names).size !== names.length ||
    values.some((value) => !value || /\p{Cc}/u.test(value))
  )
    throw new Failure(invalid);

  return { values: parsed.values, positionals: parsed.positionals };
};
