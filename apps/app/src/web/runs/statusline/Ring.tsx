const BOX = 20;

type RingProps = { percent: number | null; size?: number; width?: number };

export const Ring = ({ percent, size = 18, width }: RingProps) => {
  const line = width ? (width / size) * BOX : 2.5;
  const radius = width ? (BOX - line) / 2 : 8;
  const length = 2 * Math.PI * radius;

  return (
    <svg
      className="runtime-ring"
      width={size}
      height={size}
      viewBox={`0 0 ${BOX} ${BOX}`}
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r={radius} fill="none" strokeWidth={line} stroke="var(--border)" />
      {percent !== null && (
        <circle
          cx="10"
          cy="10"
          r={radius}
          fill="none"
          strokeWidth={line}
          stroke="currentColor"
          strokeLinecap="round"
          strokeDasharray={`${(length * Math.min(percent, 100)) / 100} ${length}`}
          transform="rotate(-90 10 10)"
        />
      )}
    </svg>
  );
};
