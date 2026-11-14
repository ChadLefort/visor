import type { CSSProperties } from 'react';

// The sheet's looks are inline: the frame's stylesheets are at their budget, and the sheet's code
// loads on its own, after the dashboard's.

/** A length at the owner's scale, as the build writes the stylesheets' own. */
export const scaled = (px: number) => `calc(${px}px * var(--scale))`;

/** A text size at the owner's scale, never under 16 px, or its own size when smaller. */
const textSize = (px: number) => `max(${Math.min(px, 16)}px, ${scaled(px)})`;

export const SCRIM: CSSProperties = {
  position: 'absolute',
  top: '10%',
  left: 0,
  zIndex: 2,
  width: '100%',
  height: '90%',
  padding: 0,
  border: 0,
  background: 'var(--scrim)',
};

export const SHEET: CSSProperties = {
  position: 'absolute',
  top: `calc(10% + ${scaled(8)})`,
  right: scaled(24),
  bottom: scaled(20),
  left: scaled(24),
  zIndex: 3,
  display: 'flex',
  width: 'auto',
  maxWidth: 'none',
  height: 'auto',
  maxHeight: 'none',
  margin: 0,
  color: 'var(--text)',
  flexDirection: 'column',
  gap: scaled(18),
  padding: `${scaled(18)} ${scaled(28)} ${scaled(24)}`,
  border: '1px solid var(--border)',
  borderRadius: scaled(22),
  background: 'var(--panel)',
  boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)',
};

export const SHEET_HEAD: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

export const SHEET_TITLE: CSSProperties = {
  margin: 0,
  fontSize: textSize(24),
  fontWeight: 500,
};

export const COLUMNS: CSSProperties = {
  display: 'grid',
  flexGrow: 1,
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: scaled(36),
  minHeight: 0,
};

export const COLUMN: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: scaled(14),
  minWidth: 0,
  minHeight: 0,
};

export const HEADING: CSSProperties = {
  margin: 0,
  color: 'var(--dim)',
  fontSize: textSize(15),
  fontWeight: 500,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
};

export const LABEL_ROW: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  fontSize: textSize(19),
};

export const LABEL: CSSProperties = { fontWeight: 500 };

export const MUTED: CSSProperties = { color: 'var(--muted)' };

export const NOTE: CSSProperties = {
  color: 'var(--muted)',
  fontSize: textSize(15),
};

export const TOGGLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: scaled(16),
  color: 'var(--text)',
  fontSize: textSize(18),
  textAlign: 'left',
};

/** The slider's 60 px track, filled to its level, a finger holding it once it lands. */
export const track = (disabled: boolean): CSSProperties => ({
  position: 'relative',
  flex: 'none',
  height: scaled(60),
  overflow: 'hidden',
  borderRadius: scaled(16),
  background: 'var(--panel-dark)',
  border: '1px solid var(--border-subtle)',
  touchAction: 'none',
  opacity: disabled ? 0.55 : 1,
});

export const fill = (share: number, disabled: boolean): CSSProperties => ({
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: 0,
  width: '100%',
  transform: `scaleX(${share})`,
  transformOrigin: 'left',
  background: disabled ? 'var(--border-strong)' : 'var(--accent-border)',
});

export const thumb = (share: number, disabled: boolean): CSSProperties => ({
  position: 'absolute',
  top: '18%',
  left: `calc(${share * 100}% - ${scaled(share * 6)})`,
  width: scaled(6),
  height: '64%',
  borderRadius: scaled(3),
  background: disabled ? 'var(--dim)' : 'var(--text)',
});

export const BIG_BUTTONS: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: scaled(12),
  marginTop: 'auto',
};

export const bigButton = (on: boolean): CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  gap: scaled(14),
  minHeight: scaled(84),
  padding: `${scaled(12)} ${scaled(16)}`,
  border: `1px solid ${on ? 'var(--accent-border)' : 'var(--border)'}`,
  borderRadius: scaled(16),
  background: on ? 'var(--accent-soft)' : 'var(--panel-light)',
  color: on ? 'var(--accent)' : 'var(--muted)',
  textAlign: 'left',
});

export const BIG_WORDS: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: scaled(3),
  color: 'var(--text)',
  fontSize: textSize(18),
  fontWeight: 500,
  lineHeight: 1.3,
};

export const SOURCES: CSSProperties = {
  display: 'flex',
  flex: '1 1 0',
  flexDirection: 'column',
  gap: scaled(8),
  minHeight: 0,
  paddingRight: scaled(10),
  overflowY: 'auto',
  overscrollBehavior: 'contain',
};

export const source = (on: boolean): CSSProperties => ({
  display: 'flex',
  flex: 'none',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: scaled(12),
  minHeight: scaled(52),
  padding: `0 ${scaled(18)}`,
  border: `1px solid ${on ? 'var(--accent-border)' : 'var(--border-subtle)'}`,
  borderRadius: scaled(12),
  background: on ? 'var(--accent-soft)' : 'var(--panel-light)',
  color: on ? 'var(--accent)' : 'var(--text)',
  fontSize: textSize(18),
  textAlign: 'left',
});

export const SOURCE_NAME: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export const SOURCE_NOTE: CSSProperties = {
  flex: 'none',
  color: 'var(--muted)',
  fontSize: textSize(15),
};

// At a large scale the pause goes under the order.
export const PHOTO_ROW: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: scaled(12),
};

// Narrower than the header's tabs, so the order and the pause share a row.
export const ORDER: CSSProperties = { padding: `0 ${scaled(14)}` };

export const PAUSE: CSSProperties = { marginLeft: 'auto' };

export const INFO: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: scaled(16),
  marginTop: 'auto',
  padding: `${scaled(14)} ${scaled(18)}`,
  border: '1px solid var(--border-subtle)',
  borderRadius: scaled(16),
  background: 'var(--panel-dark)',
};

export const dot = (live: boolean): CSSProperties => ({
  flex: 'none',
  width: scaled(12),
  height: scaled(12),
  borderRadius: '50%',
  background: live ? 'var(--accent)' : 'var(--warning)',
});

export const INFO_WORDS: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flexGrow: 1,
  gap: scaled(3),
  minWidth: 0,
  fontSize: textSize(17),
  lineHeight: 1.3,
};

export const MESSAGE: CSSProperties = {
  margin: 0,
  color: 'var(--muted)',
  fontSize: textSize(18),
};
