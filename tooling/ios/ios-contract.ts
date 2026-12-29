import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { STAGE_COPY } from '@visor/app/src/web/jira/stage-copy';
import { SECTION_ICONS } from '@visor/app/src/web/settings/section-icons';
import { GROUPS, SECTIONS } from '@visor/app/src/web/settings/sections';
import type { Section, SectionPlace } from '@visor/app/src/web/settings/sections';
import {
  IDLE_MS,
  INTRO_FADE_MS,
  INTRO_MS,
  introFrame,
  LETTER_MS,
  MASCOT_REACH,
  READ_REACH,
} from '@visor/brand/intro';
import { LOADING_RING, PULL_REFRESH } from '@visor/brand/loading-ring';
import { MASCOT_GLOW } from '@visor/brand/mascot';
import { MASCOT_INKS, MASCOT_LAYERS } from '@visor/brand/mascot-mark';
import { TALK_EYE } from '@visor/brand/talk-eye';
import { FRAME_WHITES } from '@visor/frame-shared/devices/lights';
import { FRAME_ICON_NAMES } from '@visor/frame-shared/icons/icon-names';
import { FRAME_ICONS } from '@visor/frame-shared/icons/icons';
import { CHIPS_CELL, FRAME_DIAL_RANGES } from '@visor/frame-shared/layout/cards';
import {
  CARD_LABELS,
  CARD_LIBRARY,
  FRAME_DEFAULT_ENTITY_PRESETS,
  FRAME_ENTITY_KIND_LABELS,
  FRAME_ENTITY_PRESETS,
  FRAME_KIND_PRESETS,
  SCALES,
} from '@visor/frame-shared/layout/editor';
import {
  FRAME_DEFAULT_ENTITY_SIZE,
  FRAME_ENTITY_SIZES,
  FRAME_KIND_SIZES,
} from '@visor/frame-shared/layout/layout';
import { FRAME_WEATHER_COLORS } from '@visor/frame-shared/weather/colors';
import { FRAME_CONDITIONS, FRAME_OTHER_CONDITION } from '@visor/frame-shared/weather/conditions';
import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
} from '@visor/frame-shared/weather/glyphs';
import { FRAME_BACKDROP_ART, FRAME_NIGHT_BACKDROPS } from '@visor/frame-shared/weather/weather';
import {
  FRAME_API_PATH,
  FRAME_BRIGHTNESS_RANGE,
  FRAME_GRID,
  FRAME_IDLE_AFTER,
  FRAME_IDLE_AFTER_DEFAULT,
  FRAME_IDLE_CARDS_MAX,
  FRAME_IDLE_KINDS,
  FRAME_LIGHT_STEPS,
  FRAME_LIMITS,
  FRAME_PAGE_CARDS_MAX,
  FRAME_PAGE_PATH,
  FRAME_PAGES_MAX,
  FRAME_PANEL,
  FRAME_PHOTO_FITS,
  FRAME_PHOTO_ORDERS,
  FRAME_PHOTO_SECONDS,
  FRAME_RECENT_PHOTOS,
  FRAME_RECENT_PHOTOS_NAME,
  FRAME_SERVERS_EVENT,
  FRAME_STREAM,
  FRAME_TABS_MAX,
  FRAME_TITLE_MAX,
  FrameCardKindSchema,
  FrameDeviceSchema,
  FrameLayoutSchema,
} from '@visor/frame-shared/wire/frame';
import { FRAME_APK_MAX_BYTES, FrameUpdateStateSchema } from '@visor/frame-shared/wire/update';
import { PERMISSION_ALLOW, PERMISSION_DECLINE } from '@visor/shared/agents/agent-access';
import { AGENT_TONE_FALLBACK, AGENT_TONES } from '@visor/shared/agents/agent-tones';
import {
  APPLY_SLOT,
  COUNCIL_NEEDS_REQUEST,
  COUNCIL_PHASES,
  COUNCIL_REVIEWER_LIMIT,
  COUNCIL_WORKER_LIMIT,
  SLOT_PREFIXES,
} from '@visor/shared/agents/council';
import {
  CHOICE_LABELS,
  MODE_LABELS,
  ROLE_HEADINGS,
  STATE_WORDS,
} from '@visor/shared/agents/council-progress';
import {
  DEFINITION_CHECK,
  DEFINITION_STANDING,
  DEFINITION_WORDS,
} from '@visor/shared/agents/definition-words';
import { INSTRUCTIONS_FILE_STATES } from '@visor/shared/agents/instructions';
import {
  CHARACTERS_PER_TOKEN,
  ENTRY_SEPARATOR,
  MEMORY_BUDGET_DEFAULTS,
  MEMORY_BUDGET_RANGE,
  MEMORY_BUDGET_SETTINGS,
  MEMORY_ENTRY_DEFAULT,
  MEMORY_ENTRY_RANGE,
  MEMORY_ENTRY_SETTING,
  MEMORY_NEARLY_FULL,
  MEMORY_VERDICTS,
  MEMORY_WORDS,
  MemorySummarySchema,
} from '@visor/shared/agents/memory';
import { PROJECT_INSTRUCTIONS_RANGE } from '@visor/shared/agents/project-instructions';
import { STAGE_AGENT_ROLES } from '@visor/shared/agents/stage-agents';
import { PHONE_LINE_TINT } from '@visor/shared/appearance/code-surfaces';
import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import {
  AUTO_THEME,
  AUTO_THEMES,
  BACKGROUND_LABELS,
  BADGE_INK,
  BUILT_IN_THEMES,
  DEFAULT_THEME_ID,
  MAX_CUSTOM_THEMES,
  MAX_THEME_NAME,
  PALETTE_KEYS,
  PALETTE_LABELS,
  READABLE_CONTRAST,
  READABLE_SURFACES,
  readablePalette,
  terminalPalette,
} from '@visor/shared/appearance/themes';
import { WINDOW_OPACITY } from '@visor/shared/appearance/window-look';
import { WORKING_SHIMMER } from '@visor/shared/appearance/working-shimmer';
import {
  APP_URL_SCHEME,
  AUTH_ENDPOINTS,
  BACKUP_CODE_MIN_LENGTH,
  MOBILE_SIGN_IN_ERROR_CODES,
  PASSWORD_CHANGE_NOTE,
  PASSWORD_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SERVER_API_LEVEL,
  SESSION_COOKIE_SUFFIX,
  TOTP_CODE_LENGTH,
  TRUST_DEVICE_COOKIE_SUFFIX,
  TRUST_DEVICE_DAYS,
  TWO_FACTOR_COOKIE_SUFFIX,
  TWO_FACTOR_METHODS,
} from '@visor/shared/auth/auth';
import { MOBILE_LOOPBACK_CALLBACK } from '@visor/shared/auth/mobile-callback';
import { MOBILE_SSO_CALLBACK, OIDC_PRESET_IDS } from '@visor/shared/auth/oidc';
import {
  NO_PASSWORD_COPY,
  OWNER_PASSWORD_COPY,
  PASSWORD_LENGTH_PROBLEM,
  PASSWORD_MISMATCH,
} from '@visor/shared/auth/owner-password';
import {
  BEAT_MARKS,
  BOT_KINDS,
  BOT_MARK_LABELS,
  BOT_MARK_STATES,
  BOT_SLOT_MINUTES,
  cronRunMark,
  HEARTBEAT_ROW,
} from '@visor/shared/bot/overview';
import { EXTENSION_RECEIVER_POLICY } from '@visor/shared/browser/browser-extension';
import { MAX_PICK_HTML, MAX_PICKS, PICK_MEASURE } from '@visor/shared/browser/browser-pick';
import {
  BROWSER_PAGE_EVENTS,
  BROWSER_RELAY_COMMAND,
  BROWSER_RELAY_ERROR_TOO_LARGE,
  BROWSER_RELAY_REPLY_BYTES,
  BROWSER_RELAY_ROUTES,
} from '@visor/shared/browser/native-browser-relay';
import { RECENTS_SHOWN } from '@visor/shared/browser/new-tab';
import {
  MAX_FAVORITE_ADDRESS,
  MAX_FAVORITE_TITLE,
  MAX_FAVORITES,
  NEW_TAB_SECTIONS,
} from '@visor/shared/browser/new-tab-choices';
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES } from '@visor/shared/browser/search-engine';
import {
  bundleLayout,
  DESKTOP_RUNTIME,
  LOCAL_LAUNCH_ERRORS,
} from '@visor/shared/build/desktop-runtime';
import { RELEASE_CHECK, UPDATE_EVERY_MS, UPDATE_WORDS } from '@visor/shared/build/new-release';
import {
  DEFAULT_REMINDER,
  MAX_CALENDAR_RANGE_DAYS,
  REMINDER_LABELS,
  REMINDERS,
  SHORT_REMINDER_LABELS,
} from '@visor/shared/calendar/calendar';
import type { Reminder } from '@visor/shared/calendar/calendar';
import { CALENDAR_ICON_WORDS } from '@visor/shared/calendar/calendar-icons';
import {
  CALENDAR_COLORS,
  CALENDAR_ICONS,
  CALENDAR_SOURCES,
  PICKED_CALENDAR_COLORS,
  ROSE_RED_SHARE,
} from '@visor/shared/calendar/calendar-sources';
import { EVENT_PROMPT } from '@visor/shared/calendar/event-prompt';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import { ARCHIVED_KEYS_MAX } from '@visor/shared/chats/archive';
import {
  ARTIFACT_KIND_LABELS,
  INLINE_ARTIFACT,
  SAVED_ARTIFACT,
} from '@visor/shared/chats/artifacts';
import { CHAT_FILTERS, WORK_FILTERS } from '@visor/shared/chats/chat-filters';
import { MAX_TICKET_SUMMARY, NewChatSchema } from '@visor/shared/chats/chats';
import { BURDEN_TONES } from '@visor/shared/chats/context-burden';
import {
  CONTEXT_LEVELS,
  EARLIER_SCROLL,
  MAX_EARLIER_PAGES,
} from '@visor/shared/chats/conversation';
import { HAND_OFF_FAILED } from '@visor/shared/chats/hand-offs';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import { PI_FORK_WORDS } from '@visor/shared/chats/pi-handoff';
import { REMOVAL_WORDS, TASK_CHANGED } from '@visor/shared/chats/removal';
import { FAILURE_ADVICE } from '@visor/shared/chats/stage-activity';
import { THINKING_FOLD } from '@visor/shared/chats/thinking';
import { RUNTIME_LABELS, TICKET_KINDS, TicketStatusSchema } from '@visor/shared/chats/ticket';
import { MessageSchema } from '@visor/shared/chats/transcript';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import { RUN_POLL_MS } from '@visor/shared/ci/ci-timing';
import {
  CLI_CAPABILITIES_VERSION,
  CLI_NAMES,
  CLI_OFFERS,
  CLI_PROBLEMS,
  CLI_SOURCES,
} from '@visor/shared/cli/cli-capabilities';
import type { CliCapability } from '@visor/shared/cli/cli-capabilities';
import { PROXY_DASHBOARD_HOST } from '@visor/shared/cli/managed-services';
import { CODE_SKELETON } from '@visor/shared/code/code-skeleton';
import { COMMENT_HINTS, COMMENT_ID_LINE } from '@visor/shared/code/comment-ids';
import { MAX_SNIPPETS } from '@visor/shared/code/comments';
import { EDITOR_LAUNCH_TIMEOUT_MS, EDITORS, SSH_HOST } from '@visor/shared/code/editor';
import {
  AUTOSAVE_LABELS,
  AUTOSAVE_MODES,
  DEFAULT_EDITOR_SETTINGS,
  EDITOR_SETTINGS_KEY,
  MAX_INDENT_WIDTH,
  USUAL_LANGUAGES,
} from '@visor/shared/code/editor-settings';
import { FILE_CONTEXT } from '@visor/shared/code/file-context';
import { MAX_FILE_MENTIONS } from '@visor/shared/code/file-mentions';
import { MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import { editorApiPath } from '@visor/shared/code/paths';
import {
  VIM_MAPPING_MAX_KEYS_LENGTH,
  VIM_MAPPING_MAX_MAPPINGS,
  VIM_MAPPING_MODES,
  VIM_MAPPING_MODIFIERS,
  VIM_MAPPING_NAMED_KEYS,
  VIM_MAPPING_OTHER_NAMES,
} from '@visor/shared/code/vim-mappings';
import { agentToken, COUNCIL_PREFIX, WORKFLOW_PREFIX } from '@visor/shared/composer/mentions';
import { PLACEHOLDERS } from '@visor/shared/composer/placeholders';
import { MAX_QUOTE_LENGTH } from '@visor/shared/composer/quote';
import { SLASH_COMMANDS } from '@visor/shared/composer/slash-commands';
import { MAX_UPLOADS } from '@visor/shared/composer/uploads';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import { CRON_TEMPLATES } from '@visor/shared/crons/cron-templates';
import {
  CRON_DISCORD_TARGETS,
  CRON_DRAFT_DEFAULTS,
  CRON_RUN_LABELS,
  CRON_SCHEDULE_PROBLEMS,
  CronEditSchema,
  MAX_CRON_NAME,
  MAX_CRON_TIMES,
  MAX_INTERVAL_HOURS,
  MAX_INTERVAL_MINUTES,
  MAX_MONTH_DAY,
  MAX_SCRIPT_TIMEOUT_MINUTES,
  MIN_INTERVAL_MINUTES,
  SCRIPT_TIMEOUT_MINUTES,
  SKIPPED_WITH_REASON,
} from '@visor/shared/crons/crons';
import {
  HEARTBEAT_DEFAULTS,
  HEARTBEAT_EVERY,
  HEARTBEAT_OUTCOME_LABELS,
  HEARTBEAT_QUIET,
  HEARTBEAT_SOURCE_LABELS,
  HEARTBEAT_SOURCES,
  MAX_HEARTBEAT_INSTRUCTIONS,
  MAX_HEARTBEAT_WINDOWS,
} from '@visor/shared/crons/heartbeat';
import { DEVICE_INPUT_BATCH } from '@visor/shared/devices/devices';
import {
  KEPT_CONTEXTS,
  MAX_MESSAGE,
  MESSAGE_RULES,
} from '@visor/shared/error-reports/error-report-scrub';
import {
  ERROR_REPORT_FACTS,
  ErrorReportsStatusSchema,
  REPORTING_OFF_VARIABLES,
} from '@visor/shared/error-reports/error-reports';
import { AGENT_ASK, GIT_ACTION_VERBS } from '@visor/shared/git/action-words';
import { COMMIT_IN_TEXT, COMMIT_RESOLVE_LIMIT } from '@visor/shared/git/commit-ids';
import { DEFAULT_SCOPE, DIFF_SCOPE_LABELS, DIFF_SCOPES } from '@visor/shared/git/diff-scopes';
import {
  GIT_LANE_COLORS,
  GIT_PILLS,
  GIT_REFUSALS,
  GIT_ROUTES,
  GIT_WRITE_LIMIT_MS,
  GitActionSchema,
  GitSegmentSchema,
  MAX_COMMIT_MESSAGE_LENGTH,
} from '@visor/shared/git/git';
import {
  MAX_VIEWED_FILES,
  NO_LINES_TO_SHOW,
  REVIEW_STORAGE_KEY,
  TEST_FILE_PATTERN,
} from '@visor/shared/git/viewed-files';
import {
  BRANCH_NAME,
  GITHUB_REVIEW_LABELS,
  GithubMergeResultSchema,
  GithubMergeStatusSchema,
  GithubPullSchema,
  GithubReviewerSchema,
  PULL_REQUEST_URL,
} from '@visor/shared/github/github';
import { PULL_REVIEWS } from '@visor/shared/github/github-stage';
import { PULL_FILTERS } from '@visor/shared/github/pull-lists';
import { GITHUB_MERGE_METHOD_LABELS } from '@visor/shared/github/pull-merge';
import { HELP_LINKS } from '@visor/shared/help/help-links';
import { GREETINGS } from '@visor/shared/home/greeting';
import {
  DEFAULT_HOME_CARDS,
  DEFAULT_HOME_USAGE_CORNER,
  HOME_CARD_KINDS,
  HOME_CARD_LABELS,
  HOME_CARD_VIEWS,
  HOME_CARDS_MAX,
  HOME_GRID,
  HOME_USAGE_CORNER_LABELS,
  HOME_USAGE_CORNERS,
  HOME_WEATHER_SHOWS,
} from '@visor/shared/home/home-cards';
import { homeCardPresets } from '@visor/shared/home/home-grid';
import {
  CHAT_IMAGE_SIDE,
  IMAGE_REFS_HEADER,
  IMAGE_REFS_VALUE,
  MAX_IMAGE_LENGTH,
  MAX_IMAGES,
} from '@visor/shared/images/attachments';
import {
  GITHUB_IMAGE_PATH,
  GITHUB_IMAGE_PATHS,
  MAX_GITHUB_IMAGE_URL,
} from '@visor/shared/images/github-images';
import { LOCAL_IMAGE_PATH, MEDIA_EXTENSIONS } from '@visor/shared/images/local-images';
import { SAVED_IMAGE } from '@visor/shared/images/saved-image';
import {
  BESZEL_POLL_MS,
  OVERVIEW_RANGES,
  SERVER_RANGE_LABELS,
  SERVER_RANGE_SPANS,
  SERVER_RANGES,
} from '@visor/shared/integrations/beszel';
import {
  CONTAINER_HEALTH_TEXT,
  NICE_BYTE_STEPS,
  SERVER_STATUS_TEXT,
  SERVER_TEMP_STOPS,
} from '@visor/shared/integrations/beszel-format';
import {
  BUSY_CONTAINERS,
  CONTAINER_HEALTHS,
  DISK_FULL_PERCENT,
  DISK_WARN_PERCENT,
  ServerStatusSchema,
  TEMP_HOT_C,
  TEMP_WARN_C,
} from '@visor/shared/integrations/beszel-system';
import { CONNECTING_POLL_MS, ConnectionSchema } from '@visor/shared/integrations/connection';
import { CONNECTOR_SETTINGS } from '@visor/shared/integrations/connector-settings';
import {
  BOT_CONNECTORS,
  CONNECTOR_PLACES,
  CONNECTOR_WORDS,
  HOME_LAB_CONNECTORS,
  NO_CONNECTORS,
} from '@visor/shared/integrations/connector-words';
import {
  HOME_ASSISTANT_VOICE_REPLY_MS,
  MIN_HOME_ASSISTANT_TOKEN,
} from '@visor/shared/integrations/home-assistant';
import { HOMEPAGE_KEY_ABOUT } from '@visor/shared/integrations/homepage';
import { JIRA_ATTACHMENT_PATH } from '@visor/shared/jira/jira-attachments';
import { CATEGORY_STAGES, COMMON_STAGES, JIRA_BOARD_TYPES } from '@visor/shared/jira/jira-boards';
import { JIRA_LOGIN_COPY } from '@visor/shared/jira/jira-login';
import {
  ASSIGNED_EMPTY,
  JIRA_END_STAGES,
  JIRA_KEY,
  JIRA_MAPPINGS,
  JIRA_WORK_STAGES,
} from '@visor/shared/jira/jira-panel';
import { JIRA_SETUP_COPY } from '@visor/shared/jira/jira-setup';
import { JIRA_DISCONNECTED, NO_TICKETS } from '@visor/shared/jira/my-tickets';
import {
  CONVERSATION_ROOM,
  DEVICE_PANE_WIDTH,
  HOME_EYE,
  HOME_GAP,
  HOME_ROW,
  HOME_WIDE,
  HOME_WIDEST,
  MAIN_ROOM,
  PAGE_WIDTH,
  SIDE_PANE_MIN,
} from '@visor/shared/layout/desktop-layout';
import { BACKEND_RESTART, BACKEND_RESTART_WORDS } from '@visor/shared/link/backend-restart';
import { INSTANCE_COLORS, INSTANCE_ICONS } from '@visor/shared/link/instances';
import { PAIRING_STATES } from '@visor/shared/link/link';
import {
  LINK_HELP,
  LINK_SYNC,
  LINK_WORDS,
  NEARBY_WORDS,
  VM_INSTANCES,
} from '@visor/shared/link/link-words';
import { PAIRING_POLL_MS, PAIRING_WORDS } from '@visor/shared/link/pairing';
import { OWN_MACHINE } from '@visor/shared/link/vm-address';
import {
  MODEL_MISSING,
  NO_MODEL_ACCOUNT,
  PROVIDER_SIGN_IN,
} from '@visor/shared/models/model-availability';
import { THINKING_LEVELS } from '@visor/shared/models/model-options';
import { MAX_MODEL_ID_LENGTH, MAX_PROVIDER_LENGTH } from '@visor/shared/models/model-preferences';
import {
  PROVIDER_USAGE_ERROR_REASONS,
  PROVIDER_USAGE_LABELS,
  ProviderUsageAccountSchema,
  USAGE_LEVELS,
  USAGE_LOADING_POLL_MS,
  USAGE_WINDOWS,
} from '@visor/shared/models/provider-usage';
import {
  DEFAULT_USAGE_RANGE,
  USAGE_RANGE_DAYS,
  USAGE_RANGES,
} from '@visor/shared/models/usage-history';
import { USAGE_WORDS } from '@visor/shared/models/usage-labels';
import {
  CODE_TERMINAL_ACTIONS,
  definition,
  EDITING,
  hostedEditorOwner,
  INSTANCE_SWITCH_LIMIT,
  KEY_GROUPS,
  keyActions,
  keyLabelOf,
  MAX_CHORDS,
  MAX_KEYS_PER_ACTION,
  MENU_KEYS,
  OWN_PLAIN_KEY,
  parseSequence,
  RESERVED,
} from '@visor/shared/navigation/keybindings';
import type { KeyGroup } from '@visor/shared/navigation/keybindings';
import { DEFAULT_RAIL, DIVIDER, PLACES, VIEWS } from '@visor/shared/navigation/views';
import { NEED_MARKS, NEEDS_YOU_TONES } from '@visor/shared/needs-you/needs-you';
import {
  NEED_ACTIONS,
  NEED_ROW_KINDS,
  NEED_SNOOZE_SECONDS,
  NEEDS_EVENT,
} from '@visor/shared/needs-you/needs-you-rows';
import { BACKEND_PORT, LOOPBACK_HOSTS } from '@visor/shared/network';
import {
  ALERT_PLACEHOLDER,
  ALERT_UNREADABLE_BODY,
  APNS_ACTIONS,
  APNS_CATEGORIES,
  APNS_RELAY_CHALLENGE_PATH,
  APNS_RELAY_REGISTER_PATH,
  APNS_VERIFIED_KEY,
  DEFAULT_APNS_RELAY_URL,
  LINK_REQUEST_TAG,
  LIVE_ACTIVITY_DISMISS_S,
  LIVE_ACTIVITY_HIDDEN_ORIGINS,
  LIVE_ACTIVITY_LIMITS,
  LIVE_ACTIVITY_STATUSES,
  NOTICE_EVENTS,
  PRESENCE_EVERY_MS,
  PUSH_ENVELOPE,
  PUSH_ROUTES,
  PUSH_RUN_MAC,
  RELAY_CREDENTIAL,
} from '@visor/shared/notifications/push';
import { SNOOZE_MORNING_HOUR, SNOOZE_PRESETS } from '@visor/shared/notifications/snooze';
import { objectKeys } from '@visor/shared/object-keys';
import {
  PANE_CONTENTS,
  PANE_HOST_COMMAND,
  PANE_HOST_ROUTES,
  PANE_KINDS,
  PANE_LIMITS,
  PANE_TEXT_LENGTH,
  PANES_ACTIONS,
} from '@visor/shared/panes/window-panes';
import { BACKUP_KEEP, BACKUP_RESTART_WAIT_MS } from '@visor/shared/profile/backups';
import { BACKEND_LOG, VISOR_PROFILE } from '@visor/shared/profile/profile-layout';
import {
  MAX_PROJECT_NAME,
  MAX_PROJECTS_AT_ONCE,
  PROJECT_COLORS,
  PROJECT_ICON_LABELS,
  PROJECT_ICONS,
} from '@visor/shared/projects/projects';
import type { ErrorCode } from '@visor/shared/responses';
import {
  REX_EVENTS,
  REX_SHELL_PROGRAMS,
  REX_STATUSES,
  RexActionSchema,
} from '@visor/shared/rex/rex';
import {
  EVENTS_AFTER,
  EVENTS_BEFORE,
  MENTION_SEARCH_WAIT,
  SEARCH_MIN,
  SEARCH_WAIT,
  SUGGESTED,
} from '@visor/shared/search';
import { projectSection } from '@visor/shared/sections/sections';
import type { SectionId } from '@visor/shared/sections/sections';
import {
  DEFAULT_PROMPT_CACHE,
  GITHUB_REPOSITORIES,
  PROMPT_CACHE_LABELS,
  PROMPT_CACHES,
  SETTINGS,
  WEB_FETCH_PROVIDER_LABELS,
  WEB_FETCH_PROVIDERS,
  WEB_PROVIDER_AUTOMATIC,
  WEB_SEARCH_PROVIDER_LABELS,
  WEB_SEARCH_PROVIDERS,
} from '@visor/shared/settings/settings';
import type { SettingId } from '@visor/shared/settings/settings';
import { SETTINGS_FILE_KEPT } from '@visor/shared/settings/settings-file';
import {
  CLAUDE_CODE,
  CLAUDE_PLAN,
  FEATURED,
  PROVIDER_COPY,
} from '@visor/shared/setup/provider-copy';
import { READY_COPY } from '@visor/shared/setup/ready-copy';
import {
  IMAGE_LOGIN,
  LoginMethodSchema,
  MAC_PERMISSION_INFO,
  MAC_PERMISSIONS,
  MODEL_LOGIN_POLL_MS,
  ModelLoginStateSchema,
} from '@visor/shared/setup/setup';
import { SKILLS_FOLDER } from '@visor/shared/setup/skill-choice';
import { ONWARD_COPY, SETUP_STEPS } from '@visor/shared/setup/steps';
import { LINK_CLI, SETUP_TOOL_COPY } from '@visor/shared/setup/tool-copy';
import { NEEDED_TOOLS } from '@visor/shared/setup/tool-state';
import { VISOR_SERVICE } from '@visor/shared/sharing/network-names';
import { SHARING_WORDS } from '@visor/shared/sharing/sharing-words';
import { SITE_TICKET_PARAM, VISOR_TITLE } from '@visor/shared/sites/sites';
import { MANAGED_SKILL_STATUSES } from '@visor/shared/skills/managed-skills';
import { SKILL_BLOCK, SKILL_COMMAND } from '@visor/shared/skills/skill-block';
import { DICTATION } from '@visor/shared/speech/dictation';
import { SPEECH_WORDS, VOICE_MARKER } from '@visor/shared/speech/speech';
import { QUERY_TIMING } from '@visor/shared/streams/query-timing';
import { PATCH_GROWTH_HEADERS } from '@visor/shared/streams/snapshot-patch';
import { DASHBOARD_NOTICES, QUERY_ROOTS } from '@visor/shared/streams/stream-notices';
import {
  SSE_BACKOFF_FIRST_MS,
  SSE_BACKOFF_MAX_MS,
  SSE_EVENTS,
  SSE_PING_MS,
  SSE_STALE_MS,
  VIEW_STREAMS,
} from '@visor/shared/streams/transport';
import {
  CHAT_HARNESS_NAMES,
  COMPACT_COMMAND,
  DEFAULT_HARNESS_COMMANDS,
  TERMINAL_CHAT_COMMANDS,
  TERMINAL_CHAT_EVENTS,
  TERMINAL_CHAT_LIMITS,
  TerminalChatAgentStateSchema,
  TerminalChatKeySchema,
  TerminalChatQuestionSubmitModeSchema,
  TerminalChatStateSchema,
  terminalMenu,
} from '@visor/shared/terminal/terminal-chat';
import { TerminalChatInterruptSchema } from '@visor/shared/terminal/terminal-harness';
import {
  AGENT_CLIS,
  CHAT_HARNESS_IDS,
  PANE_SHELLS_ROUTE,
  TERMINAL_LIMITS,
} from '@visor/shared/terminal/terminals';
import { MAX_LINKS, MAX_WEB_URL } from '@visor/shared/todos/planning-links';
import { TODO_SYNC_OFF } from '@visor/shared/todos/start-words';
import { TODO_REPEAT_NOTE } from '@visor/shared/todos/todo-draft';
import { MAX_TODO_NOTES, MAX_TODO_TITLE } from '@visor/shared/todos/todo-list';
import { MCP_TIER_INFO } from '@visor/shared/tools/agent-mcp';
import {
  FIRST_SENTENCE,
  MCP_CONNECTING_POLL_MS,
  MCP_STATUS_WORDS,
  McpServerInfoSchema,
} from '@visor/shared/tools/capabilities';
import { MCP_TOOL_NAME, TOOL_CATALOG } from '@visor/shared/tools/tool-catalog';
import type { ToolMetadata } from '@visor/shared/tools/tool-catalog';
import { RUN_STEPS } from '@visor/shared/transcript/tool-batches';
import { PROMPT_KEYS, PROMPT_MODES } from '@visor/shared/vim/prompt-vim';
import { inVm } from '@visor/shared/vms/in-vm';
import { NOT_IN_VM, NOT_IN_VMS, PACKAGE_NOT_IN_VM } from '@visor/shared/vms/vm-models';
import {
  NEW_VM,
  VM_ACTION_LIMITS_MS,
  VM_ACTIONS,
  VM_LIMIT_MS,
  VmNetworkSchema,
} from '@visor/shared/vms/vm-protocol';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { INSTANCE_ANSWERS } from '@visor/shared/workflow/held-start';
import {
  ADD_RUN,
  CRON_THINKING_LEVEL,
  RUN_STATE_LABELS,
  RUN_WAITING_WORDS,
  SPLIT_LINE_LIMIT,
  SPLIT_THINKING_LEVEL,
  THIS_INSTANCE,
  UNASKED_INSTANCE,
} from '@visor/shared/workflow/orchestration';
import { CHAT_SPLIT_NOTE, NO_LATER_STAGE } from '@visor/shared/workflow/runs';
import { LANE_DROP, LANE_GUTTER, SLOT } from '@visor/shared/workflow/stage-canvas-units';
import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  REVIEW_STAGE,
  SHIPPED_WORKFLOWS,
  STAGE_CANVAS_LIMIT,
  STAGE_INSTRUCTIONS_LIMIT,
  STAGE_LIMIT,
} from '@visor/shared/workflow/workflow-config';
import { SEQUENCE_MS } from '@visor/ui/keys/keymap';
import { PROVIDER_MARKS } from '@visor/ui/marks/provider-marks';
import { groupLook } from '@visor/ui/vim/key-looks';
import { MOTIONS } from '@visor/ui/vim/motions';
import { vimModeLabel } from '@visor/ui/vim/vim-modes';
import * as z from 'zod/mini';

import { ROOT } from '../repo';
import { syntaxThemes } from './cef/devtools-tokens';

export const IOS_CONTRACT = 'packages/apple/VisorKit/Sources/VisorKit/Resources/contract.json';

/** The design system's JetBrains Mono, which CoreText reads as it ships, and the copy the app bundles. */
export const MONO_FONT = 'packages/ui/src/assets/fonts/jetbrains-mono.woff2';
export const IOS_MONO_FONT = 'packages/apple/VisorUI/Fonts/jetbrains-mono.woff2';

export const GLYPH_FONT = 'packages/ui/src/assets/fonts/nerd-glyphs.woff2';
export const IOS_GLYPH_FONT = 'packages/apple/VisorUI/Fonts/nerd-glyphs.woff2';
export const GLYPH_LICENSE = 'packages/ui/src/assets/fonts/NerdFonts-LICENSE.txt';
export const IOS_GLYPH_LICENSE = 'packages/apple/VisorUI/Fonts/NerdFonts-LICENSE.txt';

const mascot = () =>
  MASCOT_LAYERS.map(({ tone, d }) => ({
    tone,
    color: tone === 'glow' || tone === 'rim' ? undefined : MASCOT_INKS[tone],
    runs: [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((run) => run.slice(1).map(Number)),
  }));

const terminalFromPalette = () =>
  terminalPalette(
    {},
    z
      .record(z.enum(PALETTE_KEYS), z.string())
      .parse(Object.fromEntries(PALETTE_KEYS.map((key) => [key, key]))),
  );

type TagDef =
  | { type: 'enum'; entries: Readonly<Record<string, string | number>> }
  | { type: 'literal'; values: readonly unknown[] };

const tagValues = ({ def }: { def: TagDef }) =>
  def.type === 'enum' ? Object.values(def.entries) : def.values;

const rexActions = () =>
  RexActionSchema.def.options.flatMap(({ shape: { action } }) => tagValues(action));

const wireValues = () => ({
  messageRoles: MessageSchema.shape.role.options,
  ticketStatuses: TicketStatusSchema.options,
  councilPhases: COUNCIL_PHASES,
  pullStates: GithubPullSchema.shape.state.options,
  mergeStatuses: GithubMergeStatusSchema.options,
  mergeOutcomes: GithubMergeResultSchema.shape.status.options,
  memoryKinds: MemorySummarySchema.shape.kind.options,
  memoryVerdicts: MEMORY_VERDICTS,
  workspaceModes: NewChatSchema.shape.mode.options,
  gitSegmentHalves: GitSegmentSchema.shape.half.options,
  gitActions: GitActionSchema.def.options.flatMap(({ shape: { kind } }) => tagValues(kind)),
  errorReportStates: ErrorReportsStatusSchema.def.options.flatMap(({ shape: { state } }) =>
    tagValues(state),
  ),
  loginMethods: LoginMethodSchema.options,
  loginStatuses: ModelLoginStateSchema.shape.status.options,
  loginPrompts: ModelLoginStateSchema.shape.prompt.def.innerType.def.options.flatMap(
    ({ shape: { type } }) => tagValues(type),
  ),
  usageErrorCodes: ProviderUsageAccountSchema.shape.errorCode.def.innerType.options,
  usageErrorReasons: PROVIDER_USAGE_ERROR_REASONS,
  mcpServerStatuses: McpServerInfoSchema.shape.status.options,
  activityStatuses: LIVE_ACTIVITY_STATUSES,
  skillStatuses: MANAGED_SKILL_STATUSES,
  instructionsFileStates: INSTRUCTIONS_FILE_STATES,
  connectionStates: ConnectionSchema.shape.state.options,
  botMarks: BOT_MARK_STATES,
  botKinds: BOT_KINDS,
  pairingStates: PAIRING_STATES,
});

// oxlint-disable-next-line visor/comments -- Swift's Regex takes case-insensitive and multiline flags inline
// A pattern as Swift's Regex reads it, its case-insensitive and multiline flags written inline.
const pattern = (regex: RegExp) =>
  `${regex.flags.includes('i') ? '(?i)' : ''}${regex.flags.includes('m') ? '(?m)' : ''}${regex.source}`;

const SHOWN = new Set([
  'label',
  'kind',
  'icon',
  'batch',
  'role',
  'standalone',
  'standaloneActions',
  'hidden',
  'hiddenUnless',
  'attachment',
  'attachmentActions',
]);

const range = (schema: z.ZodMiniType) => {
  const { minimum, exclusiveMinimum, maximum } = z.toJSONSchema(schema);

  return { min: minimum, above: exclusiveMinimum, max: maximum };
};

const jiraInterval = () => {
  const { min, max } = range(SETTINGS.jiraIntervalMs.schema);

  return { defaultMs: SETTINGS.jiraIntervalMs.default, minMs: min, maxMs: max };
};

const RANGED_SETTINGS = [
  'botChatRetentionDays',
  'projectChatRetentionDays',
  'screenshotRetentionDays',
  'automaticSpendCap',
] as const satisfies readonly SettingId[];

const settingsContract = () => ({
  keys: Object.keys(SETTINGS),
  conflict: 'settings-conflict' satisfies ErrorCode,
  ranges: Object.fromEntries(RANGED_SETTINGS.map((id) => [id, range(SETTINGS[id].schema)])),
});

const webProviders = () => ({
  automatic: WEB_PROVIDER_AUTOMATIC.label,
  search: {
    choices: WEB_SEARCH_PROVIDERS.map((id) => ({ id, label: WEB_SEARCH_PROVIDER_LABELS[id] })),
    automatic: WEB_PROVIDER_AUTOMATIC.search,
  },
  fetch: {
    choices: WEB_FETCH_PROVIDERS.map((id) => ({ id, label: WEB_FETCH_PROVIDER_LABELS[id] })),
    automatic: WEB_PROVIDER_AUTOMATIC.fetch,
  },
});

const introSteps = () =>
  Array.from({ length: INTRO_MS + 1 }, (_, ms) => ({ ms, eye: introFrame(ms).eye })).filter(
    ({ eye }, ms, all) => ms === 0 || eye !== all[ms - 1]?.eye,
  );

const git = () => ({
  laneColors: GIT_LANE_COLORS,
  refusals: GIT_REFUSALS,
  verbs: GIT_ACTION_VERBS,
  pills: GIT_PILLS,
  commitInText: pattern(COMMIT_IN_TEXT),
  commitResolveLimit: COMMIT_RESOLVE_LIMIT,
  diffScopes: {
    defaultScope: DEFAULT_SCOPE,
    named: DIFF_SCOPES,
    labels: DIFF_SCOPE_LABELS,
  },
  viewedFiles: {
    storageKey: REVIEW_STORAGE_KEY,
    maxViewed: MAX_VIEWED_FILES,
    testFilePattern: pattern(TEST_FILE_PATTERN),
  },
  writeLimitMs: GIT_WRITE_LIMIT_MS,
  routes: Object.fromEntries(
    Object.entries(GIT_ROUTES).map(([name, { method, path }]) => [name, { method, path }]),
  ),
});

const search = () => ({
  waitMs: SEARCH_WAIT,
  min: SEARCH_MIN,
  suggested: SUGGESTED,
  eventsBefore: EVENTS_BEFORE,
  eventsAfter: EVENTS_AFTER,
  mentionWaitMs: MENTION_SEARCH_WAIT,
});

const limits = () => ({
  todoTitle: MAX_TODO_TITLE,
  todoNotes: MAX_TODO_NOTES,
  webLink: MAX_WEB_URL,
  links: MAX_LINKS,
  ticketSummary: MAX_TICKET_SUMMARY,
  homeAssistantToken: MIN_HOME_ASSISTANT_TOKEN,
  highlight: MAX_HIGHLIGHT_LENGTH,
  githubImage: MAX_GITHUB_IMAGE_URL,
  commitMessage: MAX_COMMIT_MESSAGE_LENGTH,
  modelProvider: MAX_PROVIDER_LENGTH,
  modelId: MAX_MODEL_ID_LENGTH,
  calendarRangeDays: MAX_CALENDAR_RANGE_DAYS,
  quote: MAX_QUOTE_LENGTH,
  message: MAX_MESSAGE_LENGTH,
  fileMentions: MAX_FILE_MENTIONS,
  snippets: MAX_SNIPPETS,
  archivedKeys: ARCHIVED_KEYS_MAX,
  attachments: {
    images: MAX_IMAGES,
    imageLength: MAX_IMAGE_LENGTH,
    imageSide: CHAT_IMAGE_SIDE,
    files: MAX_UPLOADS,
  },
});

const shippedWorkflows = () =>
  SHIPPED_WORKFLOWS.map(({ id, name, stages }) => ({
    id,
    name,
    stages: stages.map(({ id, name, enabled, lane }) => ({ id, name, enabled, lane })),
  }));

const crons = () => ({
  maxName: MAX_CRON_NAME,
  maxTimes: MAX_CRON_TIMES,
  minutes: { min: MIN_INTERVAL_MINUTES, max: MAX_INTERVAL_MINUTES },
  hours: { min: 1, max: MAX_INTERVAL_HOURS },
  monthDays: { min: 1, max: MAX_MONTH_DAY },
  scriptMinutes: { min: 1, max: MAX_SCRIPT_TIMEOUT_MINUTES, default: SCRIPT_TIMEOUT_MINUTES },
  draft: CRON_DRAFT_DEFAULTS,
  problems: CRON_SCHEDULE_PROBLEMS,
  discordTargets: CRON_DISCORD_TARGETS,
  editFields: Object.keys(CronEditSchema.shape),
  runLabels: CRON_RUN_LABELS,
  runMarks: Object.fromEntries(
    objectKeys(CRON_RUN_LABELS).map((status) => [status, cronRunMark({ at: '', status })]),
  ),
  skippedWithReason: SKIPPED_WITH_REASON,
  templates: CRON_TEMPLATES.map((template) => ({
    ...template,
    summary: describeSchedule(template.schedule),
  })),
});

const homeContract = () => ({
  ...HOME_GRID,
  most: HOME_CARDS_MAX,
  kinds: HOME_CARD_KINDS,
  views: HOME_CARD_VIEWS,
  shows: HOME_WEATHER_SHOWS,
  defaults: DEFAULT_HOME_CARDS,
  usageCorners: HOME_USAGE_CORNERS,
  usageCorner: DEFAULT_HOME_USAGE_CORNER,
  usageCornerLabels: HOME_USAGE_CORNER_LABELS,
  presets: Object.fromEntries(HOME_CARD_KINDS.map((kind) => [kind, homeCardPresets({ kind })])),
  weather: Object.fromEntries(
    HOME_WEATHER_SHOWS.map((shows) => [shows, homeCardPresets({ kind: 'weather', shows })]),
  ),
});

const reminderChoice = (id: Reminder) => ({
  id,
  label: REMINDER_LABELS[id],
  short: SHORT_REMINDER_LABELS[id],
});

const planningContract = () => ({
  crons: crons(),
  reminders: {
    choices: REMINDERS.map(reminderChoice),
    default: reminderChoice(DEFAULT_REMINDER),
  },
  promptCaches: {
    choices: PROMPT_CACHES.map((id) => ({ id, label: PROMPT_CACHE_LABELS[id] })),
    default: { id: DEFAULT_PROMPT_CACHE, label: PROMPT_CACHE_LABELS[DEFAULT_PROMPT_CACHE] },
  },
  defaultWorkflow: { id: DEFAULT_WORKFLOW_ID, name: DEFAULT_WORKFLOW_NAME },
  thinkingLevels: THINKING_LEVELS,
  splitThinkingLevel: SPLIT_THINKING_LEVEL,
  splitLineLimit: SPLIT_LINE_LIMIT,
  cronThinkingLevel: CRON_THINKING_LEVEL,
});

const railPlaces = () =>
  PLACES.map(({ id, note, locked = false, needs, phone = false }) => ({
    id,
    note,
    locked,
    needs,
    phone,
  }));

const serversContract = () => ({
  serverRanges: SERVER_RANGES,
  serverOverviewRanges: OVERVIEW_RANGES,
  serverStatuses: ServerStatusSchema.options,
  containerHealths: CONTAINER_HEALTHS,
  beszel: {
    warnPercent: DISK_WARN_PERCENT,
    fullPercent: DISK_FULL_PERCENT,
    tempWarnC: TEMP_WARN_C,
    tempHotC: TEMP_HOT_C,
    tempStops: SERVER_TEMP_STOPS,
    statusText: SERVER_STATUS_TEXT,
    containerHealthText: CONTAINER_HEALTH_TEXT,
    niceByteSteps: NICE_BYTE_STEPS,
    busyContainers: BUSY_CONTAINERS,
    rangeLabels: SERVER_RANGE_LABELS,
    rangeSpans: SERVER_RANGE_SPANS,
    pollMs: BESZEL_POLL_MS,
  },
});

const heartbeat = () => ({
  every: HEARTBEAT_EVERY,
  quiet: HEARTBEAT_QUIET,
  windows: MAX_HEARTBEAT_WINDOWS,
  instructions: MAX_HEARTBEAT_INSTRUCTIONS,
  sources: HEARTBEAT_SOURCES.map((id) => ({ id, label: HEARTBEAT_SOURCE_LABELS[id] })),
  outcomes: HEARTBEAT_OUTCOME_LABELS,
  marks: BEAT_MARKS,
  defaults: HEARTBEAT_DEFAULTS,
});

const botContract = () => ({
  places: CONNECTOR_PLACES,
  connectors: BOT_CONNECTORS,
  homeLab: HOME_LAB_CONNECTORS,
  settings: CONNECTOR_SETTINGS,
  noConnectors: NO_CONNECTORS,
  connectingPollMs: CONNECTING_POLL_MS,
  marks: BOT_MARK_STATES.map((id) => ({ id, label: BOT_MARK_LABELS[id] })),
  slotMinutes: BOT_SLOT_MINUTES,
  heartbeatRow: HEARTBEAT_ROW,
});

const errorReportScrub = () => ({
  max: MAX_MESSAGE,
  rules: MESSAGE_RULES.map((rule) => ({
    pattern: pattern(rule.pattern),
    replacement: rule.replacement,
  })),
  contexts: KEPT_CONTEXTS,
});

const actionLabels = (info: ToolMetadata) =>
  info.actions && {
    actionLabels: Object.fromEntries(
      Object.entries(info.actions).flatMap(([action, { label }]) =>
        label ? [[action, label]] : [],
      ),
    ),
  };

const tools = () =>
  Object.fromEntries(
    Object.entries(TOOL_CATALOG).map(([name, info]: [string, ToolMetadata]) => [
      name,
      {
        ...Object.fromEntries(Object.entries(info).filter(([key]) => SHOWN.has(key))),
        ...actionLabels(info),
      },
    ]),
  );

const terminalContract = () => ({
  limits: TERMINAL_LIMITS,
  rexActions: rexActions(),
  rexStatuses: REX_STATUSES,
  rexShellPrograms: REX_SHELL_PROGRAMS,
  agentMarks: AGENT_CLIS.map(({ command, mark }) => ({ command, mark })),
  chatHarnesses: CHAT_HARNESS_IDS,
  chatHarnessNames: CHAT_HARNESS_NAMES,
  chatCommands: Object.fromEntries(
    Object.entries(TERMINAL_CHAT_COMMANDS).map(([id, { menu: _menu, ...commands }]) => [
      id,
      commands,
    ]),
  ),
  chatDefaultCommands: DEFAULT_HARNESS_COMMANDS,
  chatMenus: Object.fromEntries(CHAT_HARNESS_IDS.map((id) => [id, terminalMenu(id)])),
  chatCompactCommand: COMPACT_COMMAND,
  chatLimits: TERMINAL_CHAT_LIMITS,
  chatEvents: TERMINAL_CHAT_EVENTS,
  chatAgentStates: TerminalChatAgentStateSchema.options,
  chatInterrupts: TerminalChatInterruptSchema.options,
  chatKeys: TerminalChatKeySchema.options,
  chatStates: TerminalChatStateSchema.options,
  chatSubmitModes: TerminalChatQuestionSubmitModeSchema.options,
  fromPalette: terminalFromPalette(),
});

const themesContract = () =>
  BUILT_IN_THEMES.map((theme) => ({
    id: theme.id,
    name: theme.name,
    scheme: theme.scheme,
    syntax: theme.syntax,
    palette: theme.palette,
    terminal: terminalPalette(theme, readablePalette(theme)),
  }));

const authContract = () => ({
  sessionCookieSuffix: SESSION_COOKIE_SUFFIX,
  trustDeviceCookieSuffix: TRUST_DEVICE_COOKIE_SUFFIX,
  twoFactorCookieSuffix: TWO_FACTOR_COOKIE_SUFFIX,
  appUrlScheme: APP_URL_SCHEME,
  mobileSsoCallback: MOBILE_SSO_CALLBACK,
  mobileLoopbackCallback: MOBILE_LOOPBACK_CALLBACK,
  passwordLength: { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH },
  totpCodeLength: TOTP_CODE_LENGTH,
  backupCodeMinLength: BACKUP_CODE_MIN_LENGTH,
  trustDeviceDays: TRUST_DEVICE_DAYS,
  twoFactorMethods: TWO_FACTOR_METHODS,
  oidcPresetIds: OIDC_PRESET_IDS,
  mobileSignInErrorCodes: MOBILE_SIGN_IN_ERROR_CODES,
  authEndpoints: AUTH_ENDPOINTS,
  serverApiLevel: SERVER_API_LEVEL,
});

const notificationsContract = () => ({
  actions: APNS_ACTIONS,
  categories: APNS_CATEGORIES,
  approvalCategory: 'VISOR_APPROVAL' satisfies keyof typeof APNS_CATEGORIES,
  placeholder: ALERT_PLACEHOLDER,
  unreadableBody: ALERT_UNREADABLE_BODY,
  envelope: PUSH_ENVELOPE,
  runMac: PUSH_RUN_MAC,
  verifiedKey: APNS_VERIFIED_KEY,
  linkRequest: LINK_REQUEST_TAG,
  relay: {
    url: DEFAULT_APNS_RELAY_URL,
    challengePath: APNS_RELAY_CHALLENGE_PATH,
    registerPath: APNS_RELAY_REGISTER_PATH,
    renewAfterS: RELAY_CREDENTIAL.renewAfterS,
  },
});

const looksContract = () => ({
  readable: { surfaces: READABLE_SURFACES, contrast: READABLE_CONTRAST },
  agentTones: { colors: AGENT_TONES, fallback: AGENT_TONE_FALLBACK },
  stageAgentRoles: STAGE_AGENT_ROLES,
  calendarColors: CALENDAR_COLORS,
  pickedCalendarColors: PICKED_CALENDAR_COLORS,
  calendarIconWords: CALENDAR_ICON_WORDS,
  roseRedShare: ROSE_RED_SHARE,
  phoneLineTint: PHONE_LINE_TINT,
  plannedKinds: Object.entries(PLANNED_KINDS).map(([kind, look]) => ({ kind, ...look })),
  projects: {
    colors: PROJECT_COLORS,
    icons: PROJECT_ICONS.map((id) => ({ id, label: PROJECT_ICON_LABELS[id] })),
    nameLength: MAX_PROJECT_NAME,
    addedAtOnce: MAX_PROJECTS_AT_ONCE,
  },
});

const errorReportsContract = () => ({
  errorReportScrub: errorReportScrub(),
  errorReportingOffVariables: REPORTING_OFF_VARIABLES,
  errorReportFacts: ERROR_REPORT_FACTS,
});

const contractEvents = () => [
  ...new Set([
    ...Object.values(SSE_EVENTS),
    ...Object.values(REX_EVENTS),
    ...Object.values(TERMINAL_CHAT_EVENTS),
    ...Object.values(NOTICE_EVENTS),
    NEEDS_EVENT,
  ]),
];

const linkPatterns = () => ({
  jiraKey: JIRA_KEY.source,
  pullRequestUrl: PULL_REQUEST_URL.source,
  branchName: pattern(BRANCH_NAME),
  jiraAttachment: pattern(JIRA_ATTACHMENT_PATH),
  imagePaths: { local: LOCAL_IMAGE_PATH, github: GITHUB_IMAGE_PATH },
  githubImages: Object.fromEntries(
    [...GITHUB_IMAGE_PATHS].map(([host, path]) => [host, pattern(path)]),
  ),
});

const GITHUB = {
  mergeMethods: GITHUB_MERGE_METHOD_LABELS,
  reviewEvents: GITHUB_REVIEW_LABELS,
  filters: PULL_FILTERS,
};

const runWords = () => ({
  labels: RUN_STATE_LABELS,
  waiting: RUN_WAITING_WORDS,
  unasked: UNASKED_INSTANCE,
  here: THIS_INSTANCE,
  addRun: ADD_RUN,
});

const councilWords = () => ({
  headings: ROLE_HEADINGS,
  states: STATE_WORDS,
  choices: CHOICE_LABELS,
  modes: MODE_LABELS,
  limits: { workers: COUNCIL_WORKER_LIMIT, reviewers: COUNCIL_REVIEWER_LIMIT },
  slotPrefixes: SLOT_PREFIXES,
  applySlot: APPLY_SLOT,
  needsRequest: COUNCIL_NEEDS_REQUEST,
});

const ticketKinds = () =>
  Object.fromEntries(
    Object.entries(TICKET_KINDS).map(([kind, { label, stages }]) => [kind, { label, stages }]),
  );

const chatsContract = () => ({
  runs: runWords(),
  removal: REMOVAL_WORDS,
  chatFilters: CHAT_FILTERS,
  workFilters: WORK_FILTERS,
  sections: {
    chats: 'chats' satisfies SectionId,
    unsorted: 'unsorted' satisfies SectionId,
    projectPrefix: projectSection(''),
  },
  council: councilWords(),
  definitions: {
    kinds: DEFINITION_WORDS,
    check: DEFINITION_CHECK,
    standing: DEFINITION_STANDING,
  },
  ticketKinds: ticketKinds(),
  earlierMessages: {
    maxPages: MAX_EARLIER_PAGES,
    nearScreens: EARLIER_SCROLL.nearScreens,
    nearPixels: EARLIER_SCROLL.nearPixels,
  },
});

const githubContract = () => ({
  reviewerStates: GithubReviewerSchema.shape.state.options,
  pullReviews: PULL_REVIEWS,
  github: GITHUB,
  githubRepositories: GITHUB_REPOSITORIES,
  jiraBoardTypes: JIRA_BOARD_TYPES,
});

const svgNodes = (nodes: readonly (readonly [string, Readonly<Record<string, string>>])[]) =>
  nodes.map(([tag, attrs]) => ({ tag, attrs }));

const frameContract = () => ({
  pagePath: FRAME_PAGE_PATH,
  apiPath: FRAME_API_PATH,
  grid: FRAME_GRID,
  chipsCell: CHIPS_CELL,
  limits: {
    devices: FRAME_LIMITS.devices,
    deviceName: FRAME_LIMITS.deviceName,
    tabs: FRAME_TABS_MAX,
    pages: FRAME_PAGES_MAX,
    pageCards: FRAME_PAGE_CARDS_MAX,
    titleMax: FRAME_TITLE_MAX,
    idleMax: FRAME_IDLE_CARDS_MAX,
    pinned: FRAME_LIMITS.pinned,
    apkMaxBytes: FRAME_APK_MAX_BYTES,
  },
  brightness: FRAME_BRIGHTNESS_RANGE,
  photoSeconds: FRAME_PHOTO_SECONDS,
  photoOrders: FRAME_PHOTO_ORDERS,
  photoFitWords: FRAME_PHOTO_FITS,
  recentPhotos: { count: FRAME_RECENT_PHOTOS, name: FRAME_RECENT_PHOTOS_NAME },
  idleAfter: { choices: FRAME_IDLE_AFTER, default: FRAME_IDLE_AFTER_DEFAULT },
  idleKinds: FRAME_IDLE_KINDS,
  panel: FRAME_PANEL,
  lightSteps: FRAME_LIGHT_STEPS,
  lightWhites: FRAME_WHITES,
  dialRanges: FRAME_DIAL_RANGES,
  stream: { ...FRAME_STREAM, serversEvent: FRAME_SERVERS_EVENT },
  scales: FrameLayoutSchema.shape.scale.options,
  scaleChoices: SCALES,
  photoFits: FrameLayoutSchema.shape.photoFit.options,
  updateStates: FrameUpdateStateSchema.options,
  trusts: FrameDeviceSchema.shape.trust.def.innerType.options,
  cardKinds: FrameCardKindSchema.options,
  cardLibrary: CARD_LIBRARY,
  cardLabels: CARD_LABELS,
  entityKindLabels: FRAME_ENTITY_KIND_LABELS,
  defaultSizes: {
    kinds: FRAME_KIND_SIZES,
    entities: FRAME_ENTITY_SIZES,
    fallbackEntity: FRAME_DEFAULT_ENTITY_SIZE,
  },
  presets: {
    kinds: FRAME_KIND_PRESETS,
    entities: FRAME_ENTITY_PRESETS,
    fallbackEntity: FRAME_DEFAULT_ENTITY_PRESETS,
  },
  icons: FRAME_ICON_NAMES.map((name) => ({
    name,
    label: FRAME_ICONS[name].label,
    elements: svgNodes(FRAME_ICONS[name].node),
  })),
  weatherColors: FRAME_WEATHER_COLORS,
  weatherConditions: Object.fromEntries(
    Object.entries(FRAME_CONDITIONS).map(([key, { label, icon, tone, backdrop }]) => [
      key,
      { label, icon, tone, backdrop },
    ]),
  ),
  otherCondition: FRAME_OTHER_CONDITION,
  weatherGlyphs: Object.fromEntries(
    Object.entries(FRAME_WEATHER_GLYPHS).map(([name, nodes]) => [name, svgNodes(nodes)]),
  ),
  weatherGlyphParts: FRAME_WEATHER_GLYPH_PARTS,
  weatherBackdrops: Object.fromEntries(
    Object.entries(FRAME_BACKDROP_ART).map(([name, art]) => [
      name,
      { sky: art.sky, shapes: svgNodes(art.shapes) },
    ]),
  ),
  weatherNightBackdrops: FRAME_NIGHT_BACKDROPS,
});

const pushEndpoints = () =>
  Object.fromEntries(Object.entries(PUSH_ROUTES).map(([name, path]) => [name, `/api${path}`]));

const calendarSources = () =>
  CALENDAR_SOURCES.map(({ id, name, hideable, styled, writes }) => ({
    id,
    name,
    hideable,
    styled,
    writes,
  }));

const railContract = () => ({
  views: railPlaces(),
  defaultOrder: DEFAULT_RAIL,
  divider: DIVIDER,
});

const keysContract = () => ({
  groups: Object.entries<{ label: string; macLabel?: string }>(KEY_GROUPS).map(
    ([id, { label, macLabel }]) => ({ id, label: macLabel ?? label }),
  ),
  actions: keyActions().map((id) => {
    const { group, label, macLabel, keys: shared, macKeys, page, chain, runs } = definition(id);
    const keys = macKeys ?? shared;

    return {
      id,
      group,
      label: macLabel ?? label,
      keys,
      macLabels: keys.map((text) => keyLabelOf(text, true)),
      page,
      chain,
      runs,
      view: VIEWS.find((view) => view.action === id)?.id,
      hosted: hostedEditorOwner(id),
    };
  }),
  instanceSwitchLimit: INSTANCE_SWITCH_LIMIT,
});

const keyGroupLook = (group: KeyGroup) => {
  const { icon } = groupLook(group);

  if (!icon.displayName) throw new Error(`Key group ${group} has no icon name`);

  return { icon: icon.displayName };
};

const keyRules = () => ({
  kinds: Object.fromEntries(Object.entries(KEY_GROUPS).map(([id, { kind }]) => [id, kind])),
  maxChords: MAX_CHORDS,
  maxKeysPerAction: MAX_KEYS_PER_ACTION,
  sequenceMs: SEQUENCE_MS,
  reserved: [...RESERVED],
  menuKeys: [...MENU_KEYS],
  editing: [...EDITING],
  ownPlainKey: OWN_PLAIN_KEY,
  groupLooks: Object.fromEntries(objectKeys(KEY_GROUPS).map((id) => [id, keyGroupLook(id)])),
  codeTerminalActions: CODE_TERMINAL_ACTIONS,
});

const mascotMotion = () => ({
  typing: { letterMs: LETTER_MS, idleMs: IDLE_MS, reach: READ_REACH },
  look: { reach: MASCOT_REACH },
  mascotGlow: MASCOT_GLOW,
  talkEye: TALK_EYE,
  intro: { ms: INTRO_MS, fadeMs: INTRO_FADE_MS, steps: introSteps() },
  loadingRing: LOADING_RING,
  pullRefresh: PULL_REFRESH,
});

const eventStream = () => ({
  pingMs: SSE_PING_MS,
  staleMs: SSE_STALE_MS,
  backoffFirstMs: SSE_BACKOFF_FIRST_MS,
  backoffMaxMs: SSE_BACKOFF_MAX_MS,
});

const liveActivity = () => ({
  dismissS: LIVE_ACTIVITY_DISMISS_S,
  limits: LIVE_ACTIVITY_LIMITS,
  hiddenOrigins: LIVE_ACTIVITY_HIDDEN_ORIGINS,
});

const cssPixels = (path: string, rule: RegExp) => {
  const pixels = readFileSync(join(ROOT, path), 'utf8').match(rule)?.[1];

  if (!pixels) throw new Error(`${path} no longer has ${rule}`);

  return Number(pixels);
};

const PANELS_CSS = 'apps/app/src/web/panels/assets/panels.css';

const MESSAGES_CSS = 'apps/app/src/web/conversation/assets/messages.css';

const desktopLayout = () => ({
  pageWidth: PAGE_WIDTH,
  mainRoom: MAIN_ROOM,
  conversationRoom: CONVERSATION_ROOM,
  home: { row: HOME_ROW, gap: HOME_GAP, wide: HOME_WIDE, widest: HOME_WIDEST, eye: HOME_EYE },
  page: cssPixels('packages/ui/src/assets/styles/tokens.css', /--content-width: (\d+)px;/),
  pageWide: cssPixels(PANELS_CSS, /\n\.page-wide \{\s*width: min\(100%, (\d+)px\)/),
  asideBreakpoint: cssPixels(PANELS_CSS, /@media \(max-width: (\d+)px\) \{\s*\.page-columns/),
  jiraColumn: cssPixels(
    'apps/app/src/web/jira/assets/board.css',
    /\.board-columns \{[^}]*grid-auto-columns: minmax\((\d+)px, 1fr\)/,
  ),
  selectionShare:
    cssPixels(
      'packages/ui/src/assets/styles/base.css',
      /::selection \{\s*background: color-mix\(in srgb, var\(--accent\) (\d+)%, transparent\)/,
    ) / 100,
});

const browserContract = () => ({
  searchEngines: {
    choices: SEARCH_ENGINES.map(({ id, name, searchUrl }) => ({ id, name, searchUrl })),
    standard: DEFAULT_SEARCH_ENGINE.id,
  },
  newTab: {
    sections: NEW_TAB_SECTIONS,
    favorites: { most: MAX_FAVORITES, title: MAX_FAVORITE_TITLE, address: MAX_FAVORITE_ADDRESS },
    recents: RECENTS_SHOWN,
    dashboardHost: PROXY_DASHBOARD_HOST,
  },
  browserPicks: {
    most: MAX_PICKS,
    maxHtml: MAX_PICK_HTML,
    measure: PICK_MEASURE,
    receiver: EXTENSION_RECEIVER_POLICY,
  },
  browserRelay: {
    ...Object.fromEntries(
      Object.entries(BROWSER_RELAY_ROUTES).map(([name, path]) => [name, `/api${path}`]),
    ),
    command: BROWSER_RELAY_COMMAND,
    replyBytes: BROWSER_RELAY_REPLY_BYTES,
    tooLargeError: BROWSER_RELAY_ERROR_TOO_LARGE,
    pageEvents: BROWSER_PAGE_EVENTS,
  },
  deviceInputBatch: DEVICE_INPUT_BATCH,
});

const workflowContract = () => ({
  reviewStage: REVIEW_STAGE,
  stageCanvas: { slot: SLOT, laneDrop: LANE_DROP, laneGutter: LANE_GUTTER },
  workflowLimits: {
    stages: STAGE_LIMIT,
    instructions: STAGE_INSTRUCTIONS_LIMIT,
    canvas: STAGE_CANVAS_LIMIT,
  },
  defaultWorkflowConfig: DEFAULT_WORKFLOW,
});

const SYNTAX = await syntaxThemes();

const settingsPanesContract = () => ({
  backupKeep: BACKUP_KEEP,
  backupRestartWaitMs: BACKUP_RESTART_WAIT_MS,
  themeEditor: {
    paletteLabels: Object.entries(PALETTE_LABELS).map(([key, label]) => ({ key, label })),
    syntaxThemes: SYNTAX,
    maxName: MAX_THEME_NAME,
    maxThemes: MAX_CUSTOM_THEMES,
  },
  mcpTiers: MCP_TIER_INFO,
  editors: {
    choices: EDITORS,
    sshHost: { max: SSH_HOST.max, pattern: pattern(SSH_HOST.pattern) },
    targetPath: editorApiPath('editorTarget'),
    launchTimeoutMs: EDITOR_LAUNCH_TIMEOUT_MS,
  },
  editorSettings: {
    storageKey: EDITOR_SETTINGS_KEY,
    defaults: DEFAULT_EDITOR_SETTINGS,
    autosaveModes: AUTOSAVE_MODES.map((id) => ({ id, label: AUTOSAVE_LABELS[id] })),
    maxIndentWidth: MAX_INDENT_WIDTH,
    usualLanguages: USUAL_LANGUAGES,
  },
  vimMappings: {
    modes: VIM_MAPPING_MODES,
    maxMappings: VIM_MAPPING_MAX_MAPPINGS,
    maxKeysLength: VIM_MAPPING_MAX_KEYS_LENGTH,
    namedKeys: VIM_MAPPING_NAMED_KEYS,
    otherNames: VIM_MAPPING_OTHER_NAMES,
    modifiers: VIM_MAPPING_MODIFIERS,
  },
});

const NO_PLACE: SectionPlace = {
  windowLook: false,
  background: false,
  permissions: false,
  imageGeneration: false,
};

const shownWhen = ({ id, visible }: Section) => {
  if (!visible) return undefined;

  const flag = objectKeys(NO_PLACE).find((each) => visible({ ...NO_PLACE, [each]: true }));

  if (!flag) throw new Error(`Settings section ${id} shows for no single place flag`);

  return flag;
};

const sectionIcon = ({ id }: Section) => {
  const icon = SECTION_ICONS[id];
  const name = icon.displayName ?? '';

  return 'brandColor' in icon
    ? { icon: name.replace(/Icon$/, ''), brand: true }
    : { icon: name, brand: false };
};

const settingsSectionsContract = () => ({
  groups: GROUPS,
  sections: SECTIONS.map((section) => ({
    id: section.id,
    group: section.group,
    title: section.title,
    ...sectionIcon(section),
    terms: section.terms ?? [],
    settings: section.settings.map(({ id, label }) => ({ id, label })),
    shownWhen: shownWhen(section),
  })),
});

const ownerMessage = () => {
  const [, share, widest] =
    readFileSync(join(ROOT, MESSAGES_CSS), 'utf8').match(
      /\.message-user \.message-body \{[^}]*max-width: min\((\d+)%, (\d+)px\)/,
    ) ?? [];

  if (!share || !widest) throw new Error(`${MESSAGES_CSS} no longer caps the owner's messages`);

  return { share: Number(share) / 100, widest: Number(widest) };
};

const memoryBudgets = () => ({
  defaults: MEMORY_BUDGET_DEFAULTS,
  range: MEMORY_BUDGET_RANGE,
  settings: MEMORY_BUDGET_SETTINGS,
  entry: { ...MEMORY_ENTRY_RANGE, default: MEMORY_ENTRY_DEFAULT },
  entrySetting: MEMORY_ENTRY_SETTING,
  entrySeparator: ENTRY_SEPARATOR,
  nearlyFull: MEMORY_NEARLY_FULL,
  projectInstructions: PROJECT_INSTRUCTIONS_RANGE,
  charactersPerToken: CHARACTERS_PER_TOKEN,
});

const VIM_CSS = 'packages/ui/src/vim/assets/vim.css';
const TOOLTIP_CSS = 'packages/ui/src/controls/assets/tooltip.css';

const hintContract = () => ({
  delayMs: cssPixels(
    'packages/ui/src/controls/controls.tsx',
    /<AriaTooltipTrigger delay=\{(\d+)\}/,
  ),
  maxWidth: cssPixels(TOOLTIP_CSS, /max-width: min\((\d+)px/),
  paddingY: cssPixels(TOOLTIP_CSS, /padding: (\d+)px \d+px;/),
  paddingX: cssPixels(TOOLTIP_CSS, /padding: \d+px (\d+)px;/),
  fontSize: cssPixels(TOOLTIP_CSS, /font-size: (\d+)px;/),
  radius: cssPixels('packages/ui/src/assets/styles/tokens.css', /--radius-sm:\s*(\d+)px;/),
});

const TOKENS_CSS = 'packages/ui/src/assets/styles/tokens.css';

const vimContract = () => ({
  modes: PROMPT_MODES,
  modeLabels: Object.fromEntries(PROMPT_MODES.map((mode) => [mode, vimModeLabel(mode)])),
  keys: PROMPT_KEYS,
  sequenceMs: SEQUENCE_MS,
  landing: {
    opacity: cssPixels(VIM_CSS, /html\[data-vim-dimmed\][^}]*opacity:\s*([0-9.]+);/),
    durationMs: cssPixels(VIM_CSS, /transition:\s*opacity\s+(\d+)ms\s+ease;/),
  },
  focusRing: {
    width: cssPixels(TOKENS_CSS, /--focus-ring:\s*(\d+)px\s+solid/),
    offset: cssPixels(TOKENS_CSS, /--focus-ring-offset:\s*(-?\d+)px;/),
    defaultRadius: cssPixels(TOKENS_CSS, /--radius-sm:\s*(\d+)px;/),
  },
  motions: objectKeys(MOTIONS).map((action) => ({
    action,
    motion: MOTIONS[action],
    keys: definition(action).keys.flatMap((key) => {
      const chords = parseSequence(key);

      return chords ? [chords] : [];
    }),
  })),
});

const ownContract = () => ({
  instanceIcons: INSTANCE_ICONS,
  instanceColors: INSTANCE_COLORS,
  cli: {
    offers: CLI_OFFERS,
    sources: CLI_SOURCES,
    names: CLI_NAMES,
    problems: CLI_PROBLEMS,
    reads: CLI_CAPABILITIES_VERSION,
  },
  notifications: notificationsContract(),
  savedImage: pattern(SAVED_IMAGE),
  runSteps: RUN_STEPS,
  imageRefs: { header: IMAGE_REFS_HEADER, value: IMAGE_REFS_VALUE },
  patchGrowth: PATCH_GROWTH_HEADERS,
  voiceReplyMs: HOME_ASSISTANT_VOICE_REPLY_MS,
  artifacts: {
    saved: pattern(SAVED_ARTIFACT),
    kinds: ARTIFACT_KIND_LABELS,
    inline: INLINE_ARTIFACT,
  },
  ...errorReportsContract(),
  releaseCheck: RELEASE_CHECK,
  updates: { words: UPDATE_WORDS, everyMs: UPDATE_EVERY_MS },
});

const keyboardContract = () => ({
  rail: railContract(),
  keys: keysContract(),
  keyRules: keyRules(),
});

const weatherWords = () =>
  Object.fromEntries(Object.entries(FRAME_CONDITIONS).map(([name, { words }]) => [name, words]));

const presentationContract = () => ({
  greetings: GREETINGS,
  placeholders: PLACEHOLDERS,
  homeCards: HOME_CARD_LABELS,
  backgrounds: BACKGROUND_LABELS,
  home: homeContract(),
  ...mascotMotion(),
  liveActivity: liveActivity(),
  badgeInk: BADGE_INK,
  burdenTones: BURDEN_TONES,
  stageColors: STAGE_COLORS,
});

const paneHost = () => ({
  ...Object.fromEntries(
    Object.entries(PANE_HOST_ROUTES).map(([name, path]) => [name, `/api${path}`]),
  ),
  shells: `/api${PANE_SHELLS_ROUTE}`,
  command: PANE_HOST_COMMAND,
  actions: PANES_ACTIONS,
  contents: PANE_CONTENTS,
  kinds: PANE_KINDS,
  textLength: PANE_TEXT_LENGTH,
});

const localBackendContract = () => {
  const mac = bundleLayout('macos-arm64');

  return {
    bun: mac.bun,
    cli: `${mac.app}/${DESKTOP_RUNTIME.cli}`,
    checkoutCli: 'apps/app/src/server/local-backend/cli.ts',
    resources: mac.app,
    profile: VISOR_PROFILE,
    logFile: BACKEND_LOG,
    errorCodes: LOCAL_LAUNCH_ERRORS,
    port: BACKEND_PORT,
  };
};

const desktopWindowContract = () => ({
  windowOpacity: WINDOW_OPACITY,
  sidebarLimits: SIDEBAR_LIMITS,
  desktopLayout: desktopLayout(),
  sidePanes: { min: SIDE_PANE_MIN, deviceWidth: DEVICE_PANE_WIDTH },
  paneLimits: PANE_LIMITS,
  paneHost: paneHost(),
  localBackend: localBackendContract(),
});

const sentences = () => ({
  agentAsk: AGENT_ASK,
  failureAdvice: FAILURE_ADVICE,
  handOffFailed: HAND_OFF_FAILED,
  jiraDisconnected: JIRA_DISCONNECTED,
  jiraLogin: JIRA_LOGIN_COPY,
  jiraIntake: JIRA_SETUP_COPY.intake,
  modelMissing: MODEL_MISSING,
  noLaterStage: NO_LATER_STAGE,
  noLinesToShow: NO_LINES_TO_SHOW,
  noModelAccount: NO_MODEL_ACCOUNT,
  noPassword: NO_PASSWORD_COPY,
  noTickets: NO_TICKETS,
  ownerPassword: OWNER_PASSWORD_COPY,
  passwordChange: PASSWORD_CHANGE_NOTE,
  passwordLength: PASSWORD_LENGTH,
  passwordLengthProblem: PASSWORD_LENGTH_PROBLEM,
  passwordMismatch: PASSWORD_MISMATCH,
  piFork: { changed: PI_FORK_WORDS.changed, run: PI_FORK_WORDS.run },
  providerSignIn: PROVIDER_SIGN_IN,
  settingsFile: SETTINGS_FILE_KEPT,
  sharing: SHARING_WORDS,
  splitNote: CHAT_SPLIT_NOTE,
  taskChanged: TASK_CHANGED,
  todoRepeat: TODO_REPEAT_NOTE,
  todoSyncOff: TODO_SYNC_OFF,
});

const memoryContract = () => ({ memory: MEMORY_WORDS, memoryBudgets: memoryBudgets() });

const needsContract = () => ({
  needKinds: NEED_ROW_KINDS,
  needMarks: NEED_MARKS,
  needTones: NEEDS_YOU_TONES,
  calendarIcons: CALENDAR_ICONS,
  calendarSources: calendarSources(),
  eventPrompt: EVENT_PROMPT,
  needActions: { ids: NEED_ACTIONS, snoozeSeconds: NEED_SNOOZE_SECONDS },
  permission: { allow: PERMISSION_ALLOW, decline: PERMISSION_DECLINE },
});

const usageContract = () => ({
  levels: { usage: USAGE_LEVELS, context: CONTEXT_LEVELS },
  usagePoll: { loadingMs: USAGE_LOADING_POLL_MS },
  usageWindows: USAGE_WINDOWS,
  usageWords: USAGE_WORDS,
  providerNames: PROVIDER_USAGE_LABELS,
  usageHistory: { ranges: USAGE_RANGES, range: DEFAULT_USAGE_RANGE, days: USAGE_RANGE_DAYS },
});

const siteContract = () => ({
  visorService: VISOR_SERVICE,
  visorTitle: VISOR_TITLE,
  siteTicketParam: SITE_TICKET_PARAM,
  helpLinks: HELP_LINKS,
  eventStream: eventStream(),
  queryRoots: QUERY_ROOTS,
  dashboardNotices: DASHBOARD_NOTICES,
  controlledTabsNotice: VIEW_STREAMS.snapshot.notice,
  queryTiming: QUERY_TIMING,
  ...authContract(),
  loopbackHosts: LOOPBACK_HOSTS,
  modelLogin: {
    imageLogin: IMAGE_LOGIN,
    pollMs: MODEL_LOGIN_POLL_MS,
    copy: PROVIDER_COPY,
    featured: FEATURED,
    claudeCode: { id: CLAUDE_CODE, ...CLAUDE_PLAN },
  },
});

const runContract = () => ({
  themes: themesContract(),
  autoTheme: { id: AUTO_THEME, ...AUTO_THEMES },
  defaultTheme: DEFAULT_THEME_ID,
  checkStates: CHECK_STATE,
  runPollMs: { ...RUN_POLL_MS, instances: INSTANCE_ANSWERS.refetchInterval },
  voiceMarker: pattern(VOICE_MARKER),
  dictation: DICTATION,
  speechWords: SPEECH_WORDS,
  homepageKeyAbout: HOMEPAGE_KEY_ABOUT,
  ...keyboardContract(),
  weatherWords: weatherWords(),
  search: search(),
  snooze: { presets: SNOOZE_PRESETS, morningHour: SNOOZE_MORNING_HOUR },
});

const promptToolsContract = () => ({
  slashCommands: SLASH_COMMANDS,
  skillCommand: SKILL_COMMAND,
  skillBlock: pattern(SKILL_BLOCK),
  firstSentence: pattern(FIRST_SENTENCE),
  mentionRules: {
    workflowPrefix: WORKFLOW_PREFIX,
    councilPrefix: COUNCIL_PREFIX,
    agentPrefix: agentToken({ id: '' }).slice(1),
    newAgent: 'subagent',
    fileContext: FILE_CONTEXT,
  },
  commentIds: { line: pattern(COMMENT_ID_LINE), hints: COMMENT_HINTS },
  ...githubContract(),
  shimmer: WORKING_SHIMMER,
  codeSkeleton: CODE_SKELETON,
});

const vmsContract = () => ({
  vmNetworks: VmNetworkSchema.options,
  vmActions: [...VM_ACTIONS],
  startRuntimes: RUNTIME_LABELS,
  vms: {
    words: VM_WORDS,
    limitsMs: { ...VM_ACTION_LIMITS_MS, usual: VM_LIMIT_MS },
    setup: VM_SETUP_WORDS,
    refusedProviders: [...NOT_IN_VMS],
    refusedModel: NOT_IN_VM,
    refusedPackageModel: PACKAGE_NOT_IN_VM,
    filesIn: inVm('/'),
    ownMachine: OWN_MACHINE,
    fresh: NEW_VM,
    capability: 'vm-copies' satisfies CliCapability,
    stoppedCode: 'vm-stopped' satisfies ErrorCode,
  },
});

const setupContract = () => ({
  setupSteps: SETUP_STEPS,
  setupWords: {
    onward: ONWARD_COPY,
    ready: READY_COPY,
    linkCli: LINK_CLI,
    neededTools: NEEDED_TOOLS,
    skillsFolder: SKILLS_FOLDER.install,
  },
  setupTools: SETUP_TOOL_COPY,
});

export const iosContract = () =>
  `${JSON.stringify(
    {
      tools: tools(),
      mcpToolName: pattern(MCP_TOOL_NAME),
      mcpStatuses: MCP_STATUS_WORDS,
      mcpConnectingPollMs: MCP_CONNECTING_POLL_MS,
      mascot: mascot(),
      providerMarks: PROVIDER_MARKS.map(({ pattern, name }) => ({ pattern, name })),
      media: MEDIA_EXTENSIONS,
      events: contractEvents(),
      terminal: terminalContract(),
      ...needsContract(),
      ...linkPatterns(),
      jiraStages: { named: Object.fromEntries(COMMON_STAGES), categories: CATEGORY_STAGES },
      jiraMapping: {
        workStages: [...JIRA_WORK_STAGES],
        endStages: [...JIRA_END_STAGES],
        mappings: [...JIRA_MAPPINGS],
        stageCopy: STAGE_COPY,
      },
      assignedEmpty: ASSIGNED_EMPTY,
      connectors: CONNECTOR_WORDS,
      bot: botContract(),
      sentences: sentences(),
      limits: limits(),
      heartbeat: heartbeat(),
      ...usageContract(),
      ...siteContract(),
      ...runContract(),
      ...presentationContract(),
      git: git(),
      pushEndpoints: pushEndpoints(),
      presenceEveryMs: PRESENCE_EVERY_MS,
      backendRestart: { ...BACKEND_RESTART, words: BACKEND_RESTART_WORDS },
      linking: {
        words: LINK_WORDS,
        help: { label: LINK_HELP.label, url: LINK_HELP.url },
        sync: LINK_SYNC,
        nearby: NEARBY_WORDS,
        vms: VM_INSTANCES,
        pairing: { ...PAIRING_WORDS, pollMs: PAIRING_POLL_MS },
      },
      ...chatsContract(),
      ...serversContract(),
      ...vmsContract(),
      workflowModes: SETTINGS.workflowDefaultMode.schema.options,
      shippedWorkflows: shippedWorkflows(),
      ...planningContract(),
      jiraInterval: jiraInterval(),
      settings: settingsContract(),
      webProviders: webProviders(),
      wireValues: wireValues(),
      ...promptToolsContract(),
      ...desktopWindowContract(),
      thinkingFold: THINKING_FOLD,
      ...memoryContract(),
      ...looksContract(),
      ...ownContract(),
      ...browserContract(),
      ...workflowContract(),
      ...settingsPanesContract(),
      frame: frameContract(),
      settingsSections: settingsSectionsContract(),
      ...setupContract(),
      macPermissions: MAC_PERMISSIONS.map((id) => ({ id, ...MAC_PERMISSION_INFO[id] })),
      ownerMessage: ownerMessage(),
      vim: vimContract(),
      hint: hintContract(),
    },
    null,
    2,
  )}\n`;
