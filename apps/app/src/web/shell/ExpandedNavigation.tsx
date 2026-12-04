/* oxlint-disable react-doctor/only-export-components -- The portal target is shared by the workspace and its expanded views. */
import { createContext, use, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, FC, SetStateAction } from 'react';

import { useFrameButtons } from '~/web/commands/useDesktopMenu';

import './assets/expanded-navigation.css';

type RailTarget = { element: HTMLDivElement; sidebarId?: string; onNavigate: () => void };

const RailTargetContext = createContext<RailTarget | undefined>(undefined);

const RailRegistration = createContext<Dispatch<SetStateAction<RailTarget[]>> | undefined>(
  undefined,
);

type ExpandedNavigationProviderProps = {
  enabled: boolean;
  rail: boolean;
  children: React.ReactNode;
};

export const ExpandedNavigationProvider: FC<ExpandedNavigationProviderProps> = ({
  enabled,
  rail,
  children,
}) => {
  const [targets, setTargets] = useState<RailTarget[]>([]);
  const target = targets.at(-1);

  return (
    <RailRegistration value={enabled ? setTargets : undefined}>
      <RailTargetContext value={enabled ? target : undefined}>
        <FrameButtons rail={rail} />
        {children}
      </RailTargetContext>
    </RailRegistration>
  );
};

export const useExpandedRail = () => use(RailTargetContext);

const FrameButtons: FC<{ rail: boolean }> = ({ rail }) => {
  const target = useExpandedRail();

  useFrameButtons(rail || Boolean(target) ? 'rail' : 'heading');

  return null;
};

type RailSlotProps = {
  register: Dispatch<SetStateAction<RailTarget[]>>;
  sidebarId?: string;
  onNavigate: () => void;
};

const RailSlot: FC<RailSlotProps> = ({ register, sidebarId, onNavigate }) => {
  const element = useRef<HTMLDivElement>(null);
  const navigate = useRef(onNavigate);

  useLayoutEffect(() => {
    navigate.current = onNavigate;
  });

  useLayoutEffect(() => {
    const host = element.current;

    if (!host) return;

    const target: RailTarget = { element: host, onNavigate: () => navigate.current() };

    register((targets) => [...targets, target]);

    return () => register((targets) => targets.filter((item) => item.element !== host));
  }, [register]);

  useLayoutEffect(() => {
    const host = element.current;

    if (!host) return;

    register((targets) =>
      targets.some((item) => item.element === host && item.sidebarId !== sidebarId)
        ? targets.map((item) => (item.element === host ? { ...item, sidebarId } : item))
        : targets,
    );
  }, [register, sidebarId]);

  return (
    <div
      className="sidebar expanded-rail-slot"
      data-sidebar-toggle={sidebarId ? '' : undefined}
      ref={element}
    />
  );
};

type ExpandedRailProps = { active?: boolean; sidebarId?: string; onNavigate: () => void };

export const ExpandedRail: FC<ExpandedRailProps> = ({ active = true, sidebarId, onNavigate }) => {
  const register = use(RailRegistration);

  if (!active || !register) return null;

  return <RailSlot register={register} sidebarId={sidebarId} onNavigate={onNavigate} />;
};
