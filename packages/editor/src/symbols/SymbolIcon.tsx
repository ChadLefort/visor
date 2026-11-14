import {
  Box,
  Braces,
  Brackets,
  CircleDot,
  Component,
  File,
  Hash,
  Key,
  List,
  type LucideIcon,
  Package,
  SquareFunction,
  Tag,
  ToggleLeft,
  Type,
  Variable,
  Wrench,
  Zap,
} from 'lucide-react';
import type { FC } from 'react';

type Look = { icon: LucideIcon; tone: 'function' | 'type' | 'shape' | 'list' | 'value' | 'other' };

const FUNCTION: Look = { icon: SquareFunction, tone: 'function' };
const CLASS: Look = { icon: Box, tone: 'type' };

// What the protocol's numbers mean, from 1, with a color for each sort of thing.
const LOOKS: readonly Look[] = [
  { icon: File, tone: 'other' },
  { icon: Package, tone: 'other' },
  { icon: Braces, tone: 'other' },
  { icon: Package, tone: 'other' },
  CLASS,
  FUNCTION,
  { icon: Tag, tone: 'value' },
  { icon: Tag, tone: 'value' },
  { icon: Wrench, tone: 'function' },
  { icon: List, tone: 'list' },
  { icon: Component, tone: 'shape' },
  FUNCTION,
  { icon: Variable, tone: 'value' },
  { icon: Variable, tone: 'value' },
  { icon: Type, tone: 'other' },
  { icon: Hash, tone: 'other' },
  { icon: ToggleLeft, tone: 'other' },
  { icon: Brackets, tone: 'other' },
  { icon: Braces, tone: 'other' },
  { icon: Key, tone: 'other' },
  { icon: CircleDot, tone: 'other' },
  { icon: Hash, tone: 'list' },
  CLASS,
  { icon: Zap, tone: 'other' },
  { icon: CircleDot, tone: 'other' },
  { icon: Type, tone: 'shape' },
];

const OTHER: Look = { icon: CircleDot, tone: 'other' };

/** What sort of thing a symbol is, at a glance. */
export const SymbolIcon: FC<{ kind: number }> = ({ kind }) => {
  const { icon: Icon, tone } = LOOKS[kind - 1] ?? OTHER;

  return <Icon className="symbol-icon" data-tone={tone} size={15} aria-hidden="true" />;
};
