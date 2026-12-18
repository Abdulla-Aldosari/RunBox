/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/state.js
// Single source of truth for all mutable UI state and application data.
// Loaded first — all other webview scripts read from and write to these globals.

const vscode = acquireVsCodeApi();

// Special sentinel value stored in commandDraft to represent an explicitly empty variable.
// When a variable holds this value it is passed as "" to the resolved command template.
const RUNBOX_EMPTY_VALUE = "__EMPTY_VALUE__";

// Value stored in the variable scopes (Local/Global/session) of a Toggle variable
// while its switch is On. Off is stored as no value, so a Toggle starts Off.
// The text inserted while On lives in the command's variableMeta, not in the scopes.
const RUNBOX_TOGGLE_ON = "__TOGGLE_ON__";

// Fixed pseudo-category ID for the "Current Workspace" entry. Never stored inside
// state.data.categories — its content lives in state.workspaceCommands instead.
// Always shown as the first option in both the Categories tab and the Commands
// Browser dropdown, regardless of whether runBox.workspaceID has been created yet.
const CURRENT_WORKSPACE_CATEGORY_ID = "__current_workspace__";

// List of tabs whose selections can be saved as the "selectedTab" UI preference
const PERSISTABLE_TABS = ["recent", "favorites", "categories", "commands", "variables"];

// Options for the manual "Target Shell" selector in Add/Edit Command forms.
// Empty value ("") means "Any Shell" — no restriction, preserves current behavior.
// "powershell" and "pwsh" are distinct: Windows PowerShell 5.1 (built into every
// Windows install, powershell.exe) and PowerShell 7+ (installed separately,
// pwsh.exe) are different, independently installed programs with real syntax
// differences, not just a version number.
const TARGET_SHELL_OPTIONS = [
  { value: "", label: "Any Shell" },
  { value: "powershell", label: "Windows PowerShell" },
  { value: "pwsh", label: "PowerShell" },
  { value: "cmd", label: "Command Prompt" },
  { value: "bash", label: "Bash / Git Bash" },
  { value: "wsl", label: "WSL" },
  { value: "zsh", label: "Zsh" },
  { value: "sh", label: "Sh" },
];

// Default values for per-workspace UI selection preferences, used only until the
// first "state" message arrives from the extension with the real, per-workspace
// values read from context.workspaceState. Mirrors extension.js's
// UI_PREFERENCE_DEFAULTS. See hydrateState() (media/render.js) for how these are
// applied once the extension's payload is received.
const UI_PREFERENCE_DEFAULTS = {
  selectedTab: "recent",
  selectedCategoryId: "",
  selectedGroupId: "all",
  categoriesSelectedGroupId: "all",
  favoritesScope: "local",
};

const uiState = {
  activeTab: UI_PREFERENCE_DEFAULTS.selectedTab,
  noticeMessage: "",
  noticeIcon: "",
  noticeType: "",
  selectedCategoryId: UI_PREFERENCE_DEFAULTS.selectedCategoryId,
  selectedGroupId: UI_PREFERENCE_DEFAULTS.selectedGroupId,
  // Separate from selectedGroupId: tracks which group is selected/highlighted for
  // display, rename, or delete purposes inside the Categories & Groups tab only.
  // Kept independent so that browsing groups there never affects the Commands tab's
  // group filter (and therefore never affects the "Add with AI" button's enabled
  // state, which is driven solely by selectedGroupId).
  categoriesSelectedGroupId: UI_PREFERENCE_DEFAULTS.categoriesSelectedGroupId,
  devToolsOpen: false,
  sortingMode: false,
  editingCommandId: null,
  editSourceTab: null,
  // Search tab (transient: never persisted, starts empty every time it opens).
  searchOpen: false, // true while the Search tab exists in the tab bar
  searchQuery: "",
  searchCategoryId: "all", // "all" or a category id (CURRENT_WORKSPACE_CATEGORY_ID included)
  searchReturnTab: null, // tab to go back to when the Search tab is closed
  searchSelectedCommandRowId: null, // the highlighted result; its position is derived from this id
  pendingScrollCommandId: null,
  pendingSaveMessage: null,
  commandLocalDrafts: {}, // { [commandId]: { [varName]: value } } — workspace-local scope
  commandGlobalDrafts: {}, // { [commandId]: { [varName]: value } } — global scope
  commandSessionDrafts: {}, // { [commandId]: { [varName]: value } } — session-only (never written to disk)
  commandRemember: {},
  // { [commandId]: number } — variable saves sent but not yet confirmed by
  // "saveVariablesResult". hydrateState() keeps those drafts as they are, so a
  // "state" message read from disk before the save landed cannot revert them.
  pendingVariableSaves: {},

  columnVisibility: (function () {
    try {
      const saved = localStorage.getItem("columnVisibility");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          description: parsed.description !== undefined ? parsed.description : true,
          groups: parsed.groups !== undefined ? parsed.groups : true,
        };
      }
    } catch {}
    return { description: true, groups: true };
  })(),

  // Which optional buttons the "Actions" column renders. Shared by the Commands,
  // Favorites and Recent tabs. Run, Edit, Delete and Go to are always shown.
  actionButtonsVisibility: (function () {
    const defaults = { favorite: true, insert: true, copy: true, explain: true };
    try {
      const saved = localStorage.getItem("actionButtonsVisibility");
      if (saved) {
        const parsed = JSON.parse(saved);
        const result = {};
        Object.keys(defaults).forEach(function (key) {
          result[key] = typeof parsed[key] === "boolean" ? parsed[key] : defaults[key];
        });
        return result;
      }
    } catch {}
    return defaults;
  })(),
  recentSelectedCommandRowId: "",
  favoritesSelectedCommandRowId: "",
  commandsSelectedCommandRowId: "",
  // 'local' = workspace favorites, 'global' = global favorites
  favoritesScope: UI_PREFERENCE_DEFAULTS.favoritesScope,
};

let noticeTimer = null;
let runConfirmState = {
  commandId: null,
  resolvedCommand: "",
  selectedShellPath: null,
  selectedShellName: null,
  // Pending requestAutoVariables request; a reply with another requestId is ignored
  autoRequestId: null,
  // { name: value } auto variable values computed when the modal opened; null while pending
  autoValues: null,
};

let variableInputState = {
  commandId: null,
  action: null,
  missingVariables: [],
  inputValues: {}, // Current displayed value per variable (from active scope)
  rememberFlags: {}, // Active scope preference per variable
  localScopeBuffer: {}, // In-memory buffer for "local" scope values (NOT written to disk until Confirm)
  globalScopeBuffer: {}, // In-memory buffer for "global" scope values (NOT written to disk until Confirm)
  sessionScopeBuffer: {}, // In-memory buffer for "off" scope values
  returnToRunConfirm: false,
};

let deleteConfirmState = {
  type: null,
  id: null,
  title: "",
  template: "",
};

let categoriesModalState = {
  visible: false,
  mode: null, // 'add-category' | 'rename-category' | 'add-group' | 'rename-group'
  value: "",
};

// Enum Manager Modal state
let enumManagerState = {
  visible: false,
  varName: "",
  enumValues: [], // working copy array of {title, value, description}
  editIndex: null, // index of item being edited inline, or null
  editTitle: "",
  editValue: "",
  editDescription: "",
};

// Favorites Unified Modal state
// selectedLocal / selectedGlobal = tag selections (pre-filled based on current state)
let favoriteModalState = {
  visible: false,
  commandId: null,
  selectedLocal: false,
  selectedGlobal: false,
};

// Unfavorite Confirm Modal (normal click on iconHeartMinus in Favorites tab)
let unfavoriteConfirmState = {
  visible: false,
  commandId: null,
  scope: null, // 'local' | 'global'
};

// Edit-Edit Conflict Modal — shown when saving an "Edit Command" form discovers
// that another VS Code window changed this exact command in the meantime
// (detected via a fingerprint mismatch server-side, see lib/storage.js
// computeCommandFingerprint). By the time this modal appears the edit form has
// already closed and the command's optimistic edit is already reflected in
// state.data/state.workspaceCommands (see submitEditCommand); the user chooses
// to overwrite anyway (resubmit pendingCommand as-is) or discard and reload
// the newer version currently on disk (currentCommand).
let editConflictState = {
  visible: false,
  currentCommand: null, // the newer command object currently on disk
  pendingScope: null, // "workspace" | "global" — which section to re-save into on "overwrite anyway"
  pendingCommand: null, // this window's edited command object, ready to resubmit
};

// AI feature state
let aiState = {
  view: null, // null | 'settings' | 'prompt' | 'loading' | 'results'
  mode: null, // 'full' | 'single'
  prompt: "",
  result: null, // full mode: { category, commands }; single mode: the command object
  warnings: [], // full mode: notes about removed commands or skipped groups
  progress: null, // full mode while loading: { stage: 'outline' } or { stage: 'details', done, total, groups: [{ name, commands, status: 'queued'|'active'|'done'|'failed' }] }
  categoryId: "", // for single mode: pre-selected category
  groupId: "", // for single mode: pre-selected group
  checkedIds: {}, // { [commandId]: boolean }
  filterGroupId: "all",
  providerName: "gemini", // Initial configuration fallback value, actual providerName will be set from 'extension.js' on aiSettingsResult postMessage
  keyStatus: {},
  settingsProviderName: "gemini", // Initial configuration fallback value
  settingsModelId: "", // Selected model for current settings provider — empty = use provider's default
  apiKeyInput: "",
  error: "",
  // Provider setup metadata received from extension (ai/providers-config.js)
  aiProviderSetup: null,
  // Target shell for AI command generation — controls the syntax/style of generated commands
  shellName: "",
  // Whether the prompt history popover is currently open
  promptHistoryOpen: false,
  // If true: return to 'prompt' view after closing AI settings
  returnToPrompt: false,
  // True while the model list is being fetched from the API
  modelsLoading: false,
};

// AI Provider Setup modal state
let aiProviderSetupModalState = {
  visible: false,
  providerName: null, // 'gemini' | 'openai' | 'anthropic' | ...
};

// AI Explain modal state
let aiExplainState = {
  visible: false,
  loading: false,
  requestId: "", // identifies the pending request; results with another id are ignored
  command: "", // raw command text being explained
  markdown: "", // raw Markdown received from AI
  error: "",
};

// AI Explain language picker state (opened with Ctrl+click on .btn-explain).
// The selection is never persisted: it resets to the setting on every open.
let aiExplainLanguageState = {
  visible: false,
  command: "", // raw command text to explain
  selected: "", // language chosen in the picker
};

// AI Check Status modal state (shared by "Check Connection" and "Check Rate Limits")
let aiCheckStatusState = {
  visible: false,
  mode: null, // 'connection' | 'rateLimits'
  loading: false,
  result: null, // raw payload received from the extension (shape depends on mode)
  error: "",
};

// Set to true by hydrateState() (media/render.js) after the first "state" message
// applies payload.uiPreferences to uiState. Subsequent "state" messages (triggered
// by saves, file watchers, etc.) must NOT re-apply uiPreferences, since the user
// may have already changed tab/category/group locally and sent a newer
// saveUiPreference message that has not necessarily reached/persisted in
// context.workspaceState yet, whose stale echo would otherwise clobber the user's
// latest in-progress selection.
let uiPreferencesHydrated = false;

const state = {
  data: {
    version: 1,
    categories: [],
    commands: [],
  },
  globalCommandsFile: "",
  workspaceFolder: null,
  commandVariables: {
    commands: {},
  },
  globalCommandVariables: {
    commands: {},
  },

  terminalProfiles: {
    defaultProfile: "",
    profiles: [],
  },
  autoVariables: [],
  autoVariablesSettings: {},
  globalFavorites: [],
  localFavorites: [],
  workspaceFolders: [], // Array<{ name: string, fsPath: string }> — all open workspace folders (multi-root)
  workspaceId: "", // runBox.workspaceID for the active workspace folder; "" if not created yet
  aiOutputLanguages: [], // supported AI output languages (from the extension's closed list)
  aiExplainLanguage: "English", // runBox.aiExplainLanguage — default language for command explanations
  workspaceCommands: {
    // "Current Workspace" pseudo-category content — groups/commands private to this workspace folder
    groups: [],
    commands: [],
  },
};
