const TERMINAL_COLORS = /\p{Control}\[[0-9;]*m/gu;

export const withoutTerminalColors = (text: string) => text.replaceAll(TERMINAL_COLORS, '');
