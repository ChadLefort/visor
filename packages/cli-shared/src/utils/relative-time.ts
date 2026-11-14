/** Format an ISO date string as a relative time (e.g. "2h ago", "3d ago"). */
export const relativeTime = (iso: string): string => {
  if (!iso) return '';

  const now = Date.now();
  const then = new Date(iso).getTime();
  const diff = now - then;

  if (diff < 0) return 'just now';

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);

  if (seconds < 60) return 'just now';

  if (minutes < 60) return `${minutes}m ago`;

  if (hours < 24) return `${hours}h ago`;

  if (days < 7) return `${days}d ago`;

  if (weeks < 5) return `${weeks}w ago`;

  return `${months}mo ago`;
};
