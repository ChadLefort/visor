// oxlint-disable-next-line visor/comments -- getLocalTimeZone caches its first answer
// Not `getLocalTimeZone`, which keeps its first answer after the computer changes time zone.
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
