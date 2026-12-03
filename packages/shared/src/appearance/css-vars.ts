export type CssVars = Record<`--${string}`, string | number | undefined>;

export const cssVars = (vars: CssVars) => vars;
