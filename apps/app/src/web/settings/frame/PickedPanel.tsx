import { FRAME_PANEL } from '@visor/shared/frame/frame';
import type {
  FrameCard,
  FrameCardKind,
  FrameEntityCatalog,
  FrameLayout,
  FrameScreen,
} from '@visor/shared/frame/frame';
import { entityDomain, tabCards } from '@visor/shared/frame/frame-layout';
import { Button } from '@visor/ui/controls/controls';
import { Check, ChevronDown, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import {
  Button as AriaButton,
  CheckboxButton,
  CheckboxField,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Select,
  SelectValue,
} from 'react-aria-components';

import { IconPicker } from './IconPicker';
import {
  CARD_LABELS,
  cardLook,
  cardName,
  cardPresets,
  changeCard,
  changeTab,
  hasRoom,
  IDLE_SCREEN,
  NIGHT_SCREEN,
  removeTab,
  screenCards,
  withCards,
} from './layout-editor';
import type { SystemName } from './layout-editor';
import { MoveToPage, TabPages } from './PageControls';
import { LookSlider, NameField, StepsField } from './PanelFields';
import { RoomIcons } from './RoomIcons';
import { Segmented } from './Segmented';

import '../assets/checkbox.css';

type PanelProps = {
  layout: FrameLayout;
  screen: string;
  page: number;
  onPage: (page: number) => void;
  card?: FrameCard;
  catalog?: FrameEntityCatalog;
  systems: readonly SystemName[];
  onLayout: (layout: FrameLayout, text: string) => void;
  onPicked: (card: string | undefined) => void;
  onDraft: (layout: FrameLayout | undefined) => void;
};

type ChoiceProps = {
  label: string;
  hint?: string;
  selected: boolean;
  onChange: (selected: boolean) => void;
};

const Choice: FC<ChoiceProps> = ({ label, hint, selected, onChange }) => {
  const hintId = useId();

  return (
    <>
      <CheckboxField
        isSelected={selected}
        onChange={onChange}
        {...(hint ? { 'aria-describedby': hintId } : {})}
      >
        <CheckboxButton className="settings-checkbox se-check">
          <span className="settings-check-indicator" aria-hidden="true">
            <Check size={14} />
          </span>
          {label}
        </CheckboxButton>
      </CheckboxField>
      {hint && (
        <span id={hintId} className="se-note">
          {hint}
        </span>
      )}
    </>
  );
};

const Remove: FC<{ label: string; onPress: () => void; disabled?: boolean }> = ({
  label,
  onPress,
  disabled = false,
}) => (
  <Button className="button button-quiet se-remove" isDisabled={disabled} onPress={onPress}>
    <Trash2 size={16} aria-hidden="true" />
    {label}
  </Button>
);

const sizeHint = (card: FrameCard, screen: string) => {
  const look = cardLook(card);

  if (look.startsWith('camera')) {
    return `From 4 by 3 it plays live video while ${screen} is on screen.`;
  }

  if (look.startsWith('climate')) {
    return 'From 6 wide, minus and plus; from 5 by 4, a dial with its modes.';
  }

  if (look.startsWith('light')) return 'From 4 tall, a brightness bar beside it.';

  if (look.startsWith('sensor')) return 'From 5 wide, a graph of the last day.';

  if (look.startsWith('weather')) {
    return 'From 4 by 3, the condition, high and low; from 6 tall, details.';
  }

  if (look === 'calendar') {
    return 'Full month, week and agenda on the Android frame app; best at 16 by 9.';
  }

  if (look === 'list') return 'Taller shows more rows.';

  return undefined;
};

const WEATHER: { id: FrameCardKind & `weather-${string}`; label: string }[] = [
  { id: 'weather-now', label: 'Now' },
  { id: 'weather-hourly', label: 'Hours' },
  { id: 'weather-daily', label: 'Days' },
];

const isWeather = (kind: FrameCardKind): kind is (typeof WEATHER)[number]['id'] =>
  WEATHER.some((option) => option.id === kind);

const screenTitle = (layout: FrameLayout, screen: string) =>
  screen === IDLE_SCREEN
    ? 'Photos'
    : (layout.tabs.find((tab) => tab.id === screen)?.title ?? 'the tab');

type TitleProps = {
  card: FrameCard;
  named: string;
  entity: string | undefined;
  onChange: (card: FrameCard, text: string) => void;
};

const TitleField: FC<TitleProps> = ({ card, named, entity, onChange }) => {
  const { title: _title, ...untitled } = card;
  const shown = card.title ?? named;

  return (
    <div className="se-stack">
      <NameField
        label="Title"
        value={shown}
        maxLength={40}
        onCommit={(next) =>
          onChange(
            next === named ? untitled : { ...card, title: next },
            `Renamed the card ${next}.`,
          )
        }
      />
      {entity && shown !== entity && (
        <span className="se-note">
          Home Assistant calls it {entity}.{' '}
          <Button
            className="se-link"
            onPress={() =>
              onChange(
                entity === named ? untitled : { ...card, title: entity.slice(0, 40) },
                `Renamed the card ${entity}.`,
              )
            }
          >
            Use that
          </Button>
        </span>
      )}
    </div>
  );
};

type OptionProps = {
  card: FrameCard;
  entityKind?: FrameEntityCatalog['entities'][number]['kind'];
  shown: string;
  onChange: (card: FrameCard, text: string) => void;
};

const VACUUM_ROW: { id: 'routines' | 'controls'; label: string }[] = [
  { id: 'routines', label: 'Routines' },
  { id: 'controls', label: 'Buttons' },
];

const VacuumRow: FC<Omit<OptionProps, 'entityKind'>> = ({ card, shown, onChange }) => {
  const { controls: _controls, ...withRoutines } = card;

  return (
    <Segmented
      label="Card shows"
      options={VACUUM_ROW}
      value={card.controls ? 'controls' : 'routines'}
      onChange={(row) =>
        onChange(
          row === 'controls' ? { ...card, controls: true } : withRoutines,
          row === 'controls' ? `${shown} shows its buttons.` : `${shown} shows its routines.`,
        )
      }
      disabled={false}
    />
  );
};

const CardOption: FC<OptionProps> = ({ card, entityKind, shown, onChange }) => {
  if (entityKind === 'vacuum') return <VacuumRow card={card} shown={shown} onChange={onChange} />;

  if (isWeather(card.kind)) {
    return (
      <Segmented
        label="Shows"
        options={WEATHER}
        value={card.kind}
        onChange={(kind) => onChange({ ...card, kind }, `${shown} shows ${kind.slice(8)} now.`)}
        disabled={false}
      />
    );
  }

  if (card.kind !== 'camera') return null;

  return (
    <Choice
      label="Fill the frame when the doorbell rings"
      selected={card.ring !== false}
      onChange={(ring) =>
        onChange(
          { ...card, ring },
          ring ? `${shown} fills the frame when it rings.` : `${shown} stays in its card.`,
        )
      }
    />
  );
};

type SystemProps = {
  card: FrameCard;
  systems: readonly SystemName[];
  onChange: (card: FrameCard, text: string) => void;
};

const SystemField: FC<SystemProps> = ({ card, systems, onChange }) => (
  <Select
    className="field"
    value={card.system ?? null}
    onChange={(key) => {
      const system = systems.find((item) => item.id === key);

      if (system && system.id !== card.system) {
        onChange({ ...card, system: system.id }, `The card shows ${system.name} now.`);
      }
    }}
  >
    <Label className="se-label">System</Label>
    <AriaButton className="select-trigger">
      <SelectValue />
      <ChevronDown size={16} aria-hidden="true" />
    </AriaButton>
    <Popover className="popover">
      <ListBox items={systems}>
        {(system) => <ListBoxItem id={system.id}>{system.name}</ListBoxItem>}
      </ListBox>
    </Popover>
  </Select>
);

type SizeProps = {
  card: FrameCard;
  shown: string;
  where: string;
  onChange: (card: FrameCard, text: string) => void;
};

const SizeField: FC<SizeProps> = ({ card, shown, where, onChange }) => {
  const presets = cardPresets(card);
  const preset = presets.find((item) => item.w === card.w && item.h === card.h);
  const hint = sizeHint(card, where);

  return (
    <div className="se-stack">
      <span className="se-label">
        Size, {card.w} by {card.h} now
      </span>
      <Segmented
        inline
        label="Size"
        options={presets}
        value={preset?.id}
        onChange={(id) => {
          const next = presets.find((item) => item.id === id);

          if (next) {
            onChange(
              { ...card, w: next.w, h: next.h },
              `Made ${shown} ${next.label.toLowerCase()}.`,
            );
          }
        }}
        disabled={false}
      />
      {hint && <span className="se-note">{hint}</span>}
    </div>
  );
};

const CardPanel: FC<PanelProps & { card: FrameCard }> = ({
  layout,
  screen,
  page,
  onPage,
  card,
  catalog,
  systems,
  onLayout,
  onPicked,
}) => {
  const title = useId();
  const entity = catalog?.entities.find((item) => item.id === card.entity);
  const named = cardName(card, catalog, CARD_LABELS, systems);
  const shown = card.title ?? named;
  const where = screenTitle(layout, screen);

  const set = (next: FrameCard, text: string) =>
    onLayout(changeCard(layout, screen, next, page), text);

  const tab = layout.tabs.find((item) => item.id === screen);
  const { icon: _icon, ...plain } = card;
  const { steps: _steps, ...stepless } = card;

  return (
    <aside className="se-panel se-picked" aria-labelledby={title}>
      <div>
        <h2 id={title}>{shown}</h2>
        {card.entity && <div className="se-label">{card.entity}</div>}
      </div>
      <TitleField card={card} named={named} entity={entity?.name} onChange={set} />
      <IconPicker
        key={card.id}
        value={card.icon}
        hint='Type part of a name, like "garage" or "car".'
        onChange={(icon) => set(icon ? { ...card, icon } : plain, `Changed ${shown}'s icon.`)}
      />
      {entityDomain(card.entity ?? '') === 'light' && (
        <StepsField
          value={card.steps}
          onChange={(steps) =>
            set(steps ? { ...card, steps } : stepless, `Changed ${shown}'s quick brightness.`)
          }
        />
      )}
      <SizeField card={card} shown={shown} where={where} onChange={set} />
      <CardOption card={card} entityKind={entity?.kind} shown={shown} onChange={set} />
      {card.kind === 'server' && <SystemField card={card} systems={systems} onChange={set} />}
      {tab && tab.pages.length > 1 && (
        <MoveToPage
          layout={layout}
          tab={tab}
          card={card}
          page={page}
          name={shown}
          onPage={onPage}
          onLayout={onLayout}
        />
      )}
      <span className="sb-spacer" />
      <Remove
        label={`Remove from ${where}`}
        onPress={() => {
          onPicked(undefined);
          onLayout(
            withCards(
              layout,
              screen,
              screenCards(layout, screen, page).filter((item) => item.id !== card.id),
              page,
            ),
            `Removed ${shown} from ${where}.`,
          );
        }}
      />
    </aside>
  );
};

type CenterProps = Pick<PanelProps, 'layout' | 'onLayout'> & { tab: FrameScreen };

const CenterChoice: FC<CenterProps> = ({ layout, tab, onLayout }) => (
  <Choice
    label="Center the cards"
    hint="When a page's cards leave space, they sit in the middle of it."
    selected={tab.center === true}
    onChange={(center) =>
      onLayout(
        changeTab(layout, tab.id, { center }),
        center ? `${tab.title} centers its cards.` : `${tab.title} no longer centers its cards.`,
      )
    }
  />
);

const TabPanel: FC<PanelProps> = ({ layout, screen, page, onPage, catalog, onLayout }) => {
  const title = useId();
  const index = layout.tabs.findIndex((tab) => tab.id === screen);
  const tab = layout.tabs[index];

  if (!tab) return null;

  const { icon: _icon, ...plain } = tab;
  const cards = tabCards(tab).length;

  return (
    <aside className="se-panel se-picked" aria-labelledby={title}>
      <h2 id={title}>{tab.title}</h2>
      <NameField
        label="Name"
        value={tab.title}
        maxLength={40}
        onCommit={(next) =>
          onLayout(changeTab(layout, tab.id, { title: next }), `Renamed the tab ${next}.`)
        }
      />
      <IconPicker
        key={tab.id}
        value={tab.icon}
        hint="It shows beside the name in the frame's tabs."
        onChange={(icon) =>
          onLayout(
            {
              ...layout,
              tabs: layout.tabs.map((item) =>
                item.id === tab.id ? (icon ? { ...tab, icon } : plain) : item,
              ),
            },
            `Changed ${tab.title}'s icon.`,
          )
        }
      />
      {(tab.areaChips || tabCards(tab).some(hasRoom)) && (
        <Choice
          label="Show rooms as chips above the cards"
          selected={tab.areaChips}
          onChange={(areaChips) =>
            onLayout(
              changeTab(layout, tab.id, { areaChips }),
              areaChips ? `${tab.title} shows room chips.` : `${tab.title} hides room chips.`,
            )
          }
        />
      )}
      {tab.areaChips && (
        <RoomIcons
          layout={layout}
          tab={tab}
          {...(catalog ? { catalog } : {})}
          onLayout={onLayout}
        />
      )}
      <CenterChoice layout={layout} tab={tab} onLayout={onLayout} />
      <TabPages layout={layout} tab={tab} page={page} onPage={onPage} onLayout={onLayout} />
      <p className="se-note">
        Tab {index + 1} of {layout.tabs.length}, with {cards} {cards === 1 ? 'card' : 'cards'}. Drag
        it in the strip above to change its place.
      </p>
      <span className="sb-spacer" />
      <Remove
        label="Remove this tab"
        disabled={layout.tabs.length <= 1}
        onPress={() => onLayout(removeTab(layout, tab.id), `Removed the ${tab.title} tab.`)}
      />
    </aside>
  );
};

type Look = Pick<FrameLayout, 'panelOpacity' | 'panelBlur'>;

const lookText = ({ panelOpacity, panelBlur }: Look) =>
  panelOpacity !== undefined
    ? `The cards over the photos are ${panelOpacity}% opaque.`
    : panelBlur
      ? `The photo blurs ${panelBlur} px behind the cards.`
      : "The photo doesn't blur behind the cards.";

const PanelLook: FC<Pick<PanelProps, 'layout' | 'onLayout' | 'onDraft'>> = ({
  layout,
  onLayout,
  onDraft,
}) => {
  const [draft, setDraft] = useState<Look>({});
  const opacity = draft.panelOpacity ?? layout.panelOpacity ?? FRAME_PANEL.opacity.default;
  const blur = draft.panelBlur ?? layout.panelBlur ?? FRAME_PANEL.blur.default;

  const move = (look: Look) => {
    setDraft(look);
    onDraft({ ...layout, ...look });
  };

  const commit = (look: Look) => {
    setDraft({});
    onDraft(undefined);

    const changed =
      (look.panelOpacity !== undefined &&
        look.panelOpacity !== (layout.panelOpacity ?? FRAME_PANEL.opacity.default)) ||
      (look.panelBlur !== undefined &&
        look.panelBlur !== (layout.panelBlur ?? FRAME_PANEL.blur.default));

    if (changed) onLayout({ ...layout, ...look }, lookText(look));
  };

  return (
    <div className="se-stack">
      <LookSlider
        label="Card opacity"
        value={opacity}
        minValue={FRAME_PANEL.opacity.min}
        maxValue={FRAME_PANEL.opacity.max}
        unit="%"
        onDraft={(panelOpacity) => move({ panelOpacity })}
        onCommit={(panelOpacity) => commit({ panelOpacity })}
      />
      <LookSlider
        label="Blur behind the cards"
        value={blur}
        minValue={FRAME_PANEL.blur.min}
        maxValue={FRAME_PANEL.blur.max}
        unit=" px"
        onDraft={(panelBlur) => move({ panelBlur })}
        onCommit={(panelBlur) => commit({ panelBlur })}
      />
      <span className="se-note">
        {FRAME_PANEL.opacity.default}% and no blur is how they first looked. A blur gives the frame
        a little more to draw each time a photo changes.
      </span>
    </div>
  );
};

const ScreenNote: FC<PanelProps> = ({ screen, layout, onLayout, onDraft }) => {
  const title = useId();
  const night = screen === NIGHT_SCREEN;

  return (
    <aside className="se-panel se-picked" aria-labelledby={title}>
      <h2 id={title}>{night ? 'Night' : 'Photos'}</h2>
      <p className="se-note">
        {night
          ? 'A dim clock and nothing else. Its hours are under Night in Settings, Frame.'
          : 'Your album while the frame is idle, with these cards on top. Pick the album under Photos in Settings, Frame.'}
      </p>
      {!night && <PanelLook layout={layout} onLayout={onLayout} onDraft={onDraft} />}
    </aside>
  );
};

export const PickedPanel: FC<PanelProps> = (props) => {
  if (props.card) return <CardPanel {...props} card={props.card} />;

  if (props.screen === IDLE_SCREEN || props.screen === NIGHT_SCREEN) {
    return <ScreenNote {...props} />;
  }

  return <TabPanel {...props} />;
};
