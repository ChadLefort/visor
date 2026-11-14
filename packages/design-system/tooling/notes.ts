// What each token is for, as the design system artifact shows it. Values come from the code;
// `{alias}` names the token an alias points at.

const STAGES = {
  'stage-new': 'New work, not started.',
  'stage-building': 'The agent is building.',
  'stage-review': "Waiting on review (GitHub's pending yellow).",
  'stage-changes': 'Changes requested.',
  'stage-testing': 'In testing or QA.',
  'stage-approved': 'Approved (GitHub green).',
  'stage-merged': 'Merged (GitHub purple).',
  'stage-done': 'Done, shown with a dot.',
  'stage-stopped': 'Stopped.',
};

const GIT = {
  'git-added': 'Added files',
  'git-modified': 'Modified files',
  'git-deleted': 'Deleted files',
};

export const COLOR_NOTES: Record<string, string> = {
  'bg-solid':
    'The app background, opaque (palette key bg). The page behind everything; text, muted and dim all read on it.',
  bg: "The page background as drawn. Equals bg-solid unless the Mac window's optional transparency is on. Fields and segmented controls sit on it.",
  'sidebar-solid': 'The sidebar and tooltip ground, opaque (palette key sidebar).',
  sidebar: 'Sidebar and tooltip background as drawn; follows the window transparency like bg.',
  'panel-solid':
    'Panels, cards, menus, dialogs, code and diffs, opaque (palette key panel). The base the hover and active surfaces mix from.',
  panel: 'Cards, popovers, menus, dialogs, secondary buttons, code and diff backgrounds.',
  'panel-dark-solid': 'Inset panels, opaque (palette key panelDark).',
  'panel-dark': 'Inset wells inside a panel, such as the unchecked checkbox box.',
  'panel-light':
    'Raised panels: badges, counts, switch tracks, the selected segment and the selected sidebar row. Text, muted read on it in every theme here.',
  'surface-hover':
    'Hover fill for buttons, icon buttons, menu rows and list rows. color-mix(in srgb, panel-solid, text 3%) in tokens.css, resolved per theme.',
  'surface-active':
    'Pressed fill for buttons. color-mix(in srgb, panel-solid, text 8%), resolved per theme.',
  'pinned-bar':
    'Bars that stay put while the page scrolls under them (top bar, PR tabs), with pinned-blur behind. color-mix(in srgb, sidebar-solid 40%, bg), resolved per theme.',
  'overlay-tint':
    'The faint tint behind every overlay (palette, dialogs) under overlay-blur. Drawers have none. bg-solid at 12%.',
  border:
    'Default 1px border on buttons, fields, popovers, dialogs, tooltips and filter chips. Decorative: it sits under 3:1 against bg in the dark themes, so a field also carries its label and its bg fill.',
  'border-subtle':
    'Faint dividers: card borders, the sidebar rail edge, form-modal header and footer rules, menu group separators.',
  'border-strong':
    'Stronger lines: radio rings, kbd keys, scrollbar thumbs, hovered filter chips. color-mix(in srgb, border, text 10%), resolved per theme.',
  text: 'Primary text and icons on bg, sidebar, panel, panel-dark, panel-light and surface-hover. At least 4.5:1 on each in every theme.',
  muted:
    'Secondary text: section headings, quiet buttons, descriptions, badge text, disclosure summaries. Reads at 4.5:1 on bg, sidebar, panel, panel-dark and panel-light',
  dim: 'Faint text: icon-button glyphs at rest, placeholders, ticket keys, empty property chips, disabled menu rows. Reads at 4.5:1 on bg, sidebar, panel and panel-dark; check it before using it on panel-light.',
  accent:
    'The next action: primary button fill, selected switch, checked checkbox, selected menu text, the current nav item, Vim insert mode. Teal in One Dark; each theme sets its own. As text it reads on bg, sidebar, panel and panel-dark.',
  'accent-hover':
    'Primary button hover and text-button hover. color-mix(in srgb, accent, text 25%), resolved per theme.',
  'accent-soft':
    'Tint behind accent text: the selected nav item, selected filter chip, selected radio row, accent badge, pressed icon button. accent at 10%.',
  'accent-border':
    'Border for accent-soft items: the selected sidebar row, selected filter chip, the Vim insert badge. accent at 35%.',
  'on-accent':
    'Text and icons on an accent fill (primary button label, checked box, switch knob, selected date). Whichever of bg-solid, text and white reads best on accent, as onAccent() picks it.',
  teal: 'Visor\'s own hue: running spinners, running and completed status icons, the selected ticket key, kbd keys in which-key. Use teal, not green, for "running". Text on bg, sidebar, panel, panel-dark.',
  blue: 'Information and focus: the focus ring (through info), Vim normal and command modes, the building stage, upcoming items in Needs you. Text on bg, sidebar, panel, panel-dark.',
  cyan: 'Code highlighting and terminal cyan. Rarely UI chrome. Text on bg, sidebar, panel, panel-dark.',
  green:
    'Approved and done stages, Git additions. Not for running work (that is teal). Text on bg, sidebar, panel, panel-dark.',
  yellow:
    'The warning hue: approval and waiting, review stage, Git modifications, Vim visual and search modes. Text on bg, sidebar, panel, panel-dark.',
  orange: 'The testing stage and API apps in Deploy. Text on bg, sidebar, panel, panel-dark.',
  red: 'The danger hue: errors, blockers, stopped work, changes requested, Git deletions, destructive actions. Text on bg, sidebar, panel, panel-dark.',
  purple:
    "The owner and shell mode: the composer's shell-mode ring (magenta), the owner's initials avatar, merged pull requests, which-key leader keys. Text on bg, sidebar, panel, panel-dark.",
  string: 'Strings and inline code. Text on bg, sidebar, panel, panel-dark.',
  danger:
    'Blockers, errors, invalid fields and destructive buttons and menu items. Alias of {alias}.',
  'danger-soft': 'Tint behind danger text: the danger button and danger badge. red at 8%.',
  'danger-border': 'Border of the danger button. red at 35%.',
  warning:
    'Approval and waiting: approval prompts, Needs-you marks, overdue property chips, the visual-mode ring. Alias of {alias}.',
  'warning-soft': 'Tint behind warning text: warning badges and warning notices. yellow at 8%.',
  'warning-border': 'Border of warning notices. yellow at 30%.',
  info: 'The focus ring color and Vim normal mode. Alias of {alias}.',
  'info-soft': 'Tint behind info text. blue at 10%.',
  'info-border': 'Border of the Vim normal and command badges. blue at 35%.',
  ...Object.fromEntries(
    Object.entries(STAGES).map(([name, use]) => [
      name,
      `Stage color: ${use} Alias of {alias}; always paired with the stage name.`,
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(GIT).map(([name, use]) => [
      name,
      `${use} in the file tree, finder and status line. Alias of {alias}.`,
    ]),
  ),
};

export const SPACE_NOTES = {
  'space-1': 'Tight gaps: badge icon gap, popover padding, between sidebar rows and nav items.',
  'space-2':
    'Default gap inside controls (icon to label), field label to input, badge side padding, menu row vertical padding.',
  'space-3':
    'Field and menu-row side padding, sidebar row side padding, gaps between filters and dialog actions.',
  'space-4': 'Button side padding, switch label gap, form-modal header padding.',
  'space-5': 'Key-guide and settings section insets.',
  'space-6': 'Dialog padding and form-modal body side padding.',
  'space-8': 'Column gaps between large groups.',
  'space-10': 'Large offsets, such as which-key clearing the status line.',
};

export const RADIUS_NOTES = {
  'radius-xs': 'Inline code, keys (kbd), date segments, checkbox boxes.',
  'radius-sm': 'Buttons, icon buttons, fields, menu rows, tooltips, the Vim badge.',
  'radius-md': 'Sidebar rows and nav items, the segmented control.',
  'radius-lg': 'Cards, panels and popovers.',
  'radius-xl': 'The composer, the palette and dialogs.',
  'radius-pill': 'Badges, counts, filter and property chips, switch tracks.',
};

export const SIZE_NOTES = {
  'control-height': 'Minimum height of buttons, fields, selects and radio rows.',
  'focus-ring-offset':
    'Draws the 2px info focus ring (--focus-ring: 2px solid info) inside its element so it never covers a neighbor.',
};

export const SHADOW_NOTES = {
  'shadow-raised': 'The selected segment in a segmented control.',
  'shadow-popover':
    'Popovers, menus, tooltips, which-key and the settings save bar. Never dialogs or the palette.',
};

// fontSize is a tokens.css size variable, or px where a component sets its own.
export const TYPE_GROUPS = [
  {
    name: 'Interface',
    family: 'sans',
    styles: [
      {
        name: 'title-settings',
        fontSize: 'text-2xl',
        lineHeight: 1.55,
        fontWeight: 600,
        sample: 'Settings',
        usage: 'text-2xl. Settings and setup page titles.',
      },
      {
        name: 'title-page',
        fontSize: 'text-xl',
        lineHeight: 1.55,
        fontWeight: 400,
        sample: 'Calendar',
        usage:
          'text-xl. Page titles (page-title h1), calendar and CI headings. The brand word in the sidebar is 22px too.',
      },
      {
        name: 'title-dialog',
        fontSize: '20px',
        lineHeight: 1.55,
        fontWeight: 700,
        sample: 'Remove this ticket?',
        usage: 'Confirm dialog heading (h2 at 20px, browser bold).',
      },
      {
        name: 'heading',
        fontSize: 'text-lg',
        lineHeight: 1.55,
        fontWeight: 600,
        sample: 'New task',
        usage: 'text-lg. Form-modal and key-guide headings.',
      },
      {
        name: 'body',
        fontSize: 'text-md',
        lineHeight: 1.55,
        fontWeight: 400,
        sample: 'The agent is reproducing the bug in a fresh worktree.',
        usage:
          'text-md, the 16px base. Body copy, field values, messages. Never shrink text to fit more.',
      },
      {
        name: 'label',
        fontSize: 'text-sm',
        lineHeight: 1.55,
        fontWeight: 500,
        sample: 'Approve',
        usage:
          'text-sm. Button labels, field labels, menu rows, chips, descriptions and sidebar meta.',
      },
      {
        name: 'section-heading',
        fontSize: 'text-sm',
        lineHeight: 1.55,
        fontWeight: 600,
        sample: 'Needs you',
        usage:
          'text-sm 600 in muted. Sidebar section headings (nav-heading); also primary button labels.',
      },
      {
        name: 'tooltip',
        fontSize: '13px',
        lineHeight: 1.4,
        fontWeight: 400,
        sample: 'Refresh tickets',
        usage: 'Tooltip text.',
      },
      {
        name: 'caption',
        fontSize: 'text-xs',
        lineHeight: 1.55,
        fontWeight: 400,
        sample: '3 running',
        usage: 'text-xs. Small UI text; use sparingly.',
      },
    ],
  },
  {
    name: 'Code',
    family: 'mono',
    styles: [
      {
        name: 'code',
        fontSize: 'text-sm',
        lineHeight: 1.55,
        fontWeight: 400,
        sample: 'bun run check',
        usage: 'Code, diffs, mono fields (field-mono) and the key guide.',
      },
      {
        name: 'badge',
        fontSize: 'text-xs',
        lineHeight: 1.6,
        fontWeight: 500,
        sample: 'PROJ-1234',
        usage: 'Badges, counts and ticket keys (text-xs, mono).',
      },
      {
        name: 'vim-mode',
        fontSize: 'text-xs',
        lineHeight: 1,
        fontWeight: 600,
        sample: 'NORMAL',
        usage: 'The Vim mode badge.',
      },
    ],
  },
];

export const BASE_CSS = 'packages/ui/src/assets/styles/base.css';
export const TOKENS_CSS = 'packages/ui/src/assets/styles/tokens.css';

export const META = {
  source: 'github',
  repo: 'ChadLefort/visor',
  package: 'packages/ui',
  paths: {
    tokens: [
      BASE_CSS,
      TOKENS_CSS,
      'packages/shared/src/appearance/themes.ts',
      'packages/ui/src/themes/css.ts',
    ],
    fonts: [
      'packages/ui/src/assets/fonts/roboto.woff2',
      'packages/ui/src/assets/fonts/jetbrains-mono.woff2',
    ],
    assets: [
      'packages/brand/src/sentinel-mark.ts',
      'packages/brand/src/svg.ts',
      'packages/brand/src/image.node.ts',
      'packages/ui/src/SentinelMark.tsx',
    ],
    docs: ['DESIGN.md', 'docs/internal/north-star.md', 'README.md'],
  },
  components: {
    Button: 'packages/ui/src/assets/styles/components.css',
    IconButton: 'packages/ui/src/controls.tsx',
    TextField: 'packages/ui/src/assets/styles/components.css',
    Select: 'packages/ui/src/assets/styles/components.css',
    Switch: 'packages/ui/src/assets/styles/components.css',
    Checkbox: 'apps/app/src/web/settings/assets/checkbox.css',
    Badge: 'packages/ui/src/assets/styles/components.css',
    PropertyChip: 'packages/ui/src/PropertyChip.tsx',
    Tooltip: 'packages/ui/src/controls.tsx',
    Menu: 'packages/ui/src/assets/styles/components.css',
    Dialog: 'packages/ui/src/ConfirmDialog.tsx',
    Toast: 'packages/ui/src/Toasts.tsx',
    Card: 'packages/ui/src/assets/styles/components.css',
    SidebarRow: 'apps/app/src/web/shell/assets/sidebar.css',
    SectionHeading: 'apps/app/src/web/shared/SectionToggle.tsx',
    VimModeBadge: 'packages/ui/src/vim/assets/vim.css',
    Avatar: 'apps/app/src/web/profile/Avatar.tsx',
  },
};

export const SHADOW_NOTE =
  'Neutral shadows only, softer on light themes (packages/ui/src/themes/css.ts). Dialogs and the palette have no shadow; no colored shadows or glows.';
