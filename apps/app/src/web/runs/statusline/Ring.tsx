const RADIUS = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const Ring = ({ percent, size = 18 }: { percent: number | null; size?: number }) => (
  <svg className="runtime-ring" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r={RADIUS} fill="none" strokeWidth="2.5" stroke="var(--border)" />
    {percent !== null && (
      <circle
        cx="10"
        cy="10"
        r={RADIUS}
        fill="none"
        strokeWidth="2.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeDasharray={`${(CIRCUMFERENCE * Math.min(percent, 100)) / 100} ${CIRCUMFERENCE}`}
        transform="rotate(-90 10 10)"
      />
    )}
  </svg>
);
