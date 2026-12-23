import './features.css';

import { useEffect, useRef, useState } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { DotCanvas } from '../dither/DotCanvas';
import type { Scene } from '../dither/DotCanvas';
import { Caption } from '../motion/Caption';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { FEATURE_GROUPS, FEATURES } from './feature-list';
import { FEATURES_LOOP, FEATURES_REST, momentAt } from './features-timeline';
import type { Moment } from './features-timeline';
import { swarm } from './swarm';

const NOTHING: Scene = () => () => undefined;

export const Features = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), FEATURES_LOOP, FEATURES_REST);
  const [picked, setPicked] = useState<{ from: number; to: number; at: number }>();
  const [sceneAt, setSceneAt] = useState<(moment: Moment) => Scene>();

  const moment = picked
    ? { ...picked, elapsed: t < picked.at ? FEATURES_LOOP : t - picked.at }
    : momentAt(t);

  const shown = FEATURES[moment.to];

  useEffect(() => {
    const icons = ref.current?.querySelectorAll<SVGElement>('.feature svg') ?? [];

    setSceneAt(() => swarm([...icons]));
  }, []);

  const pick = (name: string | undefined) => {
    const to = FEATURES.findIndex((feature) => feature.name === name);

    if (to >= 0 && to !== moment.to) setPicked({ from: moment.to, to, at: t });
  };

  return (
    <Section
      ref={ref}
      id="features"
      name="features"
      words="and a lot more. pick one, or just watch."
      field="halo"
    >
      <div className="panel features">
        <div className="feature-show">
          <DotCanvas className="feature-dots" scene={sceneAt?.(moment) ?? NOTHING} />
          <Caption mark={shown?.name ?? 'visor'}>
            {shown?.line ?? 'Everything below is in it today.'}
          </Caption>
        </div>
        <ToggleButtonGroup
          className="feature-groups"
          aria-label="Features"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={shown ? [shown.name] : []}
          onSelectionChange={(keys) => pick([...keys][0]?.toString())}
        >
          {FEATURE_GROUPS.map(({ title, features }) => (
            <div key={title}>
              <h3>{title}</h3>
              {features.map(({ name, Icon }) => (
                <ToggleButton
                  key={name}
                  id={name}
                  className="feature"
                  onHoverStart={() => pick(name)}
                >
                  <Icon size={16} aria-hidden="true" /> {name}
                </ToggleButton>
              ))}
            </div>
          ))}
        </ToggleButtonGroup>
      </div>
    </Section>
  );
};
