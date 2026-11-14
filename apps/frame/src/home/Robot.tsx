import type { VacuumPhase } from './vacuum';

const LIGHT: Record<VacuumPhase, string> = {
  cleaning: 'var(--accent)',
  docked: 'var(--accent)',
  home: 'var(--blue)',
  paused: 'var(--muted)',
  idle: 'var(--muted)',
  needs: 'var(--danger, var(--warning))',
};

// The side brush's three bristles, spinning while it cleans.
const Brush = ({ spinning }: { spinning: boolean }) => (
  <g transform="translate(-62 -60)">
    <g className={spinning ? 'robot-spin' : undefined}>
      <circle r={26} fill="none" />
      {[0, 120, 240].map((angle) => (
        <line
          key={angle}
          x2={26 * Math.cos((angle * Math.PI) / 180)}
          y2={26 * Math.sin((angle * Math.PI) / 180)}
          stroke="var(--muted)"
          strokeWidth={3}
          strokeLinecap="round"
        />
      ))}
      <circle r={5} fill="var(--border-strong)" />
    </g>
  </g>
);

// Seen from above, front up: the bumper, the lidar turret and the status light.
const Body = ({ phase, mini }: { phase: VacuumPhase; mini: boolean }) => (
  <>
    <circle
      r={88}
      fill={mini ? 'var(--muted)' : 'var(--panel-light)'}
      stroke={mini ? 'var(--text)' : 'var(--border-strong)'}
      strokeWidth={mini ? 6 : 3}
    />
    <path
      d="M-68 -56 A88 88 0 0 1 68 -56"
      fill="none"
      stroke="var(--border)"
      strokeWidth={9}
      strokeLinecap="round"
    />
    {phase === 'cleaning' && (
      <g transform="translate(0 -18)">
        <g className="robot-sweep">
          <circle r={34} fill="none" />
          <path d="M0 0 L0 -34 A34 34 0 0 1 29.4 -17 Z" fill={LIGHT[phase]} opacity={0.45} />
        </g>
      </g>
    )}
    <circle cy={-18} r={22} fill="var(--bg)" stroke="var(--muted)" strokeWidth={2} />
    <circle cy={-18} r={6} fill={LIGHT[phase]} />
    <circle cy={44} r={12} fill="var(--bg)" stroke="var(--border-strong)" strokeWidth={2} />
    <circle
      className={phase === 'docked' ? 'robot-breathe' : undefined}
      cy={44}
      r={5}
      fill={LIGHT[phase]}
    />
  </>
);

const FLOOR = Array.from({ length: 13 }, (_, row) => -150 + row * 24);

const Scene = ({ phase, mini }: { phase: VacuumPhase; mini: boolean }) => {
  const robot = (
    <>
      <Brush spinning={phase === 'cleaning'} />
      <Body phase={phase} mini={mini} />
    </>
  );

  switch (phase) {
    case 'cleaning':
      return (
        <>
          {!mini && (
            <g className="robot-floor" opacity={0.8}>
              {FLOOR.map((y) => (
                <line
                  key={y}
                  x1={-120}
                  x2={120}
                  y1={y}
                  y2={y}
                  stroke="var(--panel-light)"
                  strokeWidth={2}
                />
              ))}
            </g>
          )}
          <g className="robot-bob">{robot}</g>
        </>
      );
    case 'docked':
      return (
        <>
          <rect
            x={-74}
            y={58}
            width={148}
            height={56}
            rx={16}
            fill="var(--panel-dark)"
            stroke="var(--border)"
            strokeWidth={2}
          />
          {robot}
        </>
      );
    case 'home':
      return (
        <>
          <rect
            x={88}
            y={-60}
            width={34}
            height={120}
            rx={10}
            fill="var(--panel-dark)"
            stroke="var(--border)"
            strokeWidth={2}
          />
          <g className="robot-home">
            <g transform="scale(0.62) rotate(90)">{robot}</g>
          </g>
        </>
      );
    case 'needs':
      return (
        <>
          <circle
            className="robot-alarm"
            r={104}
            fill="none"
            stroke={LIGHT.needs}
            strokeWidth={6}
          />
          {robot}
        </>
      );
    default:
      return robot;
  }
};

/**
 * The vacuum from above, drawn by what it's doing: cleaning, its side brush spins, its lidar sweeps
 * and the floor slides under it; docked, its light breathes; heading home, it rolls to the dock; in
 * trouble, a ring pulses. A mini one, in an icon box, is lighter and has no floor. Nothing moves
 * for people who ask for less motion.
 */
export const Robot = ({
  phase,
  size,
  mini = false,
}: {
  phase: VacuumPhase;
  size: number;
  mini?: boolean;
}) => (
  <svg
    className="robot"
    width={size}
    height={size}
    viewBox="-130 -130 260 260"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <clipPath id="robot-round">
        <circle r={128} />
      </clipPath>
    </defs>
    <g clipPath="url(#robot-round)">
      <Scene phase={phase} mini={mini} />
    </g>
  </svg>
);
