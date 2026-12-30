// oxlint-disable-next-line visor/comments -- the rate of Pi's estimateTokens, for text that isn't a whole message
export const tokensFor = (characters: number) => Math.ceil(characters / 4);
