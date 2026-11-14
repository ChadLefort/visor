/* oxlint-disable react-doctor/only-export-components -- The context hook sits beside its provider. */
import { ChevronRight, type LucideIcon } from 'lucide-react';
import {
  createContext,
  type FC,
  Fragment,
  type ReactNode,
  type Ref,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  Menu,
  MenuItem,
  MenuSection,
  Popover,
  Separator,
  SubmenuTrigger,
  Text,
} from 'react-aria-components';

import { useBottomSheetReady } from '../bottom-sheet/bottom-sheet-state';
import { BottomSheet } from '../bottom-sheet/BottomSheet';
import { Button } from '../controls';
import { useIsMobile } from '../useIsMobile';
import { fallbackSections } from './fallback';
import { listenForLongPress } from './long-press';
import { listenForMenuKey } from './menu-key';
import './assets/context-menu.css';

export type ContextMenuItem = {
  id: string;
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  tone?: 'danger';
  isDisabled?: boolean;
  onAction?: () => void;
  items?: ContextMenuItem[];
};

// Each inner list is a group; groups are separated by a rule.
export type ContextMenuSections = (ContextMenuItem | false | undefined)[][];

type MenuEvent = {
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  defaultPrevented?: boolean;
  preventDefault: () => void;
};

type OpenMenu = (event: MenuEvent, sections: ContextMenuSections) => void;

type MenuState = { x: number; y: number; touch: boolean; sections: ContextMenuItem[][] };

// A finger covers the point it pressed, so a touch menu opens clear of it rather than under it.
const TOUCH_OFFSET = 28;

const ContextMenuContext = createContext<OpenMenu | undefined>(undefined);

export const useContextMenu = () => useContext(ContextMenuContext);

// Keyboard-opened menus report no pointer, so they open under the focused element.
const menuPosition = (event: MenuEvent) => {
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };

  const rect = event.target instanceof Element ? event.target.getBoundingClientRect() : undefined;

  return { x: rect?.left ?? 0, y: rect?.bottom ?? 0 };
};

const menuAt = (event: MenuEvent, sections: ContextMenuItem[][]): MenuState => ({
  ...menuPosition(event),
  touch: window.matchMedia('(pointer: coarse)').matches,
  sections,
});

const visibleSections = (sections: ContextMenuSections) =>
  sections
    .map((section) => section.filter((item): item is ContextMenuItem => Boolean(item)))
    .filter((section) => section.length > 0);

type ContextMenuEntryProps = { item: ContextMenuItem; ref?: Ref<HTMLDivElement> };

const ContextMenuEntry: FC<ContextMenuEntryProps> = ({ item, ref }) => {
  const Icon = item.icon;

  const entry = (
    <MenuItem
      ref={ref}
      id={item.id}
      textValue={item.label}
      isDisabled={item.isDisabled}
      onAction={item.onAction}
      data-tone={item.tone}
    >
      <span className="context-menu-icon" aria-hidden="true">
        {Icon && <Icon size={15} />}
      </span>
      <Text slot="label">{item.label}</Text>
      {item.shortcut && <Keyboard>{item.shortcut}</Keyboard>}
      {item.items && <ChevronRight className="context-menu-chevron" size={14} aria-hidden="true" />}
    </MenuItem>
  );

  if (!item.items) return entry;

  return (
    <SubmenuTrigger>
      {entry}
      <Popover className="popover context-menu" offset={-4}>
        <Menu aria-label={item.label}>
          {item.items.map((child) => (
            <ContextMenuEntry key={child.id} item={child} />
          ))}
        </Menu>
      </Popover>
    </SubmenuTrigger>
  );
};

type MobileMenuLevelProps = {
  label: string;
  sections: ContextMenuItem[][];
  onAction: (item: ContextMenuItem) => void;
};

const MobileMenuLevel: FC<MobileMenuLevelProps> = ({ label, sections, onAction }) => {
  const ready = useBottomSheetReady();
  const [firstItem, setFirstItem] = useState<HTMLDivElement | null>(null);
  const first = sections.flat().find((item) => !item.isDisabled);

  useEffect(() => {
    if (ready) firstItem?.focus({ preventScroll: true });
  }, [ready, firstItem]);

  return (
    <Menu className="context-menu-mobile" aria-label={label}>
      {sections.map((section) => (
        <MenuSection key={section[0]?.id} aria-label={section[0]?.label}>
          {section.map((item) => (
            <ContextMenuEntry
              key={item.id}
              ref={item.id === first?.id ? setFirstItem : undefined}
              item={{ ...item, items: undefined, onAction: () => onAction(item) }}
            />
          ))}
        </MenuSection>
      ))}
    </Menu>
  );
};

type MobileContextMenuProps = { menu: MenuState; onClose: () => void };

const MobileContextMenu: FC<MobileContextMenuProps> = ({ menu, onClose }) => {
  const [path, setPath] = useState<ContextMenuItem[]>([]);
  const current = path.at(-1);
  const sections = current?.items ? [current.items] : menu.sections;

  return (
    <BottomSheet
      title={current?.label ?? 'Actions'}
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {current && (
        <Button className="button button-quiet" onPress={() => setPath(path.slice(0, -1))}>
          Back
        </Button>
      )}
      <MobileMenuLevel
        key={current?.id ?? 'root'}
        label={current?.label ?? 'Actions'}
        sections={sections}
        onAction={(item) => {
          if (item.items) {
            setPath([...path, item]);

            return;
          }

          item.onAction?.();
          onClose();
        }}
      />
    </BottomSheet>
  );
};

// The desktop app never shows the engine's own menu; text and links get ours instead.
const useDesktopFallbackMenu = (desktop: boolean, setMenu: (menu: MenuState) => void) => {
  useEffect(() => {
    if (!desktop) return;

    const listener = (event: MouseEvent) => {
      if (event.defaultPrevented) return;

      event.preventDefault();

      const sections = fallbackSections(event.target);

      // The desktop app only has a mouse.
      if (sections.length) setMenu({ ...menuPosition(event), touch: false, sections });
    };

    document.addEventListener('contextmenu', listener);

    return () => document.removeEventListener('contextmenu', listener);
  }, [desktop, setMenu]);
};

type DesktopContextMenuProps = {
  menu?: MenuState;
  anchor: RefObject<HTMLSpanElement | null>;
  onClose: () => void;
};

const DesktopContextMenu: FC<DesktopContextMenuProps> = ({ menu, anchor, onClose }) => (
  <Popover
    className="popover context-menu"
    trigger="ContextMenu"
    aria-label="Actions"
    triggerRef={anchor}
    isOpen={menu !== undefined}
    onOpenChange={(isOpen) => {
      if (!isOpen) onClose();
    }}
    placement="bottom start"
    offset={menu?.touch ? TOUCH_OFFSET : 2}
  >
    {/* Outside a MenuTrigger the menu does not close itself after an action. */}
    <Menu aria-label="Actions" autoFocus="first" onClose={onClose}>
      {(menu?.sections ?? []).map((section, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Fallback for an empty section; sections don't reorder while the menu is open.
        <Fragment key={section[0]?.id ?? index}>
          {index > 0 && <Separator />}
          <MenuSection aria-label={section[0]?.label}>
            {section.map((item) => (
              <ContextMenuEntry key={item.id} item={item} />
            ))}
          </MenuSection>
        </Fragment>
      ))}
    </Menu>
  </Popover>
);

type ContextMenuProviderProps = {
  /** In the desktop app, which has no menu of its own for text and links. */
  desktop?: boolean;
  children: ReactNode;
};

// One menu for the whole app, opened at the pointer by any component's onContextMenu.
export const ContextMenuProvider: FC<ContextMenuProviderProps> = ({
  desktop = false,
  children,
}) => {
  const anchor = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<MenuState>();
  const mobile = useIsMobile();

  const open: OpenMenu = (event, sections) => {
    // The innermost menu wins, like a chat's inside its project's.
    if (event.defaultPrevented) return;

    const visible = visibleSections(sections);

    if (!visible.length) return;

    event.preventDefault();
    setMenu(menuAt(event, visible));
  };

  useDesktopFallbackMenu(desktop, setMenu);
  useEffect(() => listenForLongPress(document), []);
  useEffect(() => listenForMenuKey(document), []);

  return (
    <ContextMenuContext value={open}>
      {children}
      <span
        ref={anchor}
        aria-hidden="true"
        className="context-menu-anchor"
        style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
      />
      {mobile && menu && (
        <MobileContextMenu
          key={`${menu.x}:${menu.y}`}
          menu={menu}
          onClose={() => setMenu(undefined)}
        />
      )}
      {!mobile && (
        <DesktopContextMenu
          key={menu ? `${menu.x}:${menu.y}` : 'closed'}
          menu={menu}
          anchor={anchor}
          onClose={() => setMenu(undefined)}
        />
      )}
    </ContextMenuContext>
  );
};
