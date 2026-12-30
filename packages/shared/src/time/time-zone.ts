// oxlint-disable-next-line visor/comments -- not getLocalTimeZone, which keeps its first answer after the computer changes time zone
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
