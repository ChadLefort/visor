// oxlint-disable-next-line visor/comments -- matches Pi's estimateTokens heuristic
// Pi's estimateTokens rate, about four characters a token, for text that isn't a whole message.
export const tokensFor = (characters: number) => Math.ceil(characters / 4);
