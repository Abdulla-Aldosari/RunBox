# Project Codebase Map (Full Reference)

> Auto-generated. Read-only reference for GitHub.

## Project Overview

**RunBox** is a VS Code extension that provides a webview panel for managing and running terminal commands with support for variables, favorites, and AI-generated commands.

Two separate execution contexts:

| Context | Location | Module System |
| - | - | - |
| **Extension Host (Node.js)** | `extension.js` + `lib/` | CommonJS (`require` / `module.exports`) |
| **Webview (Browser)** | `media/` | Plain `<script>` tags — shared `window` global scope |

---

## Extension Side — File Map

### `extension.js`

**Entry point.** Panel creation, status bar item, `onDidReceiveMessage` routing dispatch table, `postState()`, `getWebviewHtml()`. Does **not** contain any business logic — delegates everything to `lib/`.

**`postState(panel)`** is defined as a closure inside `activate()` so it has access to `context` (the `ExtensionContext`). On every call it: reads `context.workspaceState.get("activeWorkspaceFolder")`, resolves the active workspace folder via `resolveActiveWorkspaceFolder()`, syncs `workspaceState` if the resolved value differs from what was stored (e.g. the saved folder was removed from the workspace), and sends `workspaceFolders: Array<{ name, fsPath }>` alongside the resolved `workspaceFolder` in the state payload to the webview.

**Per-workspace UI selection preferences (`uiPreferences`):** the last-used active tab, selected category/group (Commands tab), selected group (Categories & Groups tab), and favorites scope are stored in `context.workspaceState.get("uiPreferences")`, an object keyed by preference name, merged over `UI_PREFERENCE_DEFAULTS` (`extension.js`) before being sent as `payload.uiPreferences` on every `postState()`. This is scoped per-workspace (unlike the webview's `localStorage`, which is shared globally across every VS Code window on the machine) so that closing the panel on one project and reopening it on an unrelated project never leaks the other project's last tab/category/group selection. When no folder is open (empty window), `context.workspaceState` has no stable per-project identity, so reads simply fall back to `UI_PREFERENCE_DEFAULTS` each time, which is expected. The webview applies `payload.uiPreferences` to `uiState` only once, on the very first `"state"` message after `"ready"` (guarded by `uiPreferencesHydrated`, `media/state.js`); every later `"state"` message leaves the user's current in-session selections untouched. Each selection change is sent immediately to the extension via a `saveUiPreference` message (`saveUiPreference(key, value)`, `media/utils.js`), which writes only that one key into `context.workspaceState` without triggering a full `postState()` refresh.

**`setupPanel(targetPanel)`** wires up a brand-new webview panel (sets `iconPath`, computes `isDev`/`devModuleFiles`, sets `webview.html`, attaches the `onDidReceiveMessage` dispatch table, registers `onDidDispose`, and calls `postState(targetPanel)`). It is only ever called once, by the `runBox.openPanel` command, right after `createWebviewPanel()`. `targetPanel.onDidDispose` only nulls the outer `panel` variable when `panel === targetPanel`, so a stale dispose from a superseded panel can never null out a newer, still-open one.

**Variable field shortcuts (`Ctrl/Cmd+Shift+O` / `Ctrl/Cmd+Shift+E`):** `package.json` declares the commands `runBox.variable.pickFile` and `runBox.variable.toggleEmpty` (hidden from the Command Palette with `menus.commandPalette` `when: false`) and binds them to `ctrl+shift+o` / `ctrl+shift+e` (`cmd+shift+o` / `cmd+shift+e` on macOS). The keybindings carry a `when` clause on the context keys `runBox.variableFilePickable` (pick file) and `runBox.variableFieldFocused` (toggle empty), both combined with `activeWebviewPanelId == 'runBoxPanel'`, so they only override VS Code's own shortcuts (Go to Symbol, Explorer) while a variable field has focus. The webview reports its focus state with the `variableFieldFocus` message; `setVariableFieldContext(focused, filePickable)` in `activate()` mirrors it into the two context keys via `setContext`. Only the panel tracked in `panel` may update the keys (the payload is coerced to strict booleans), and both keys are reset to `false` in `onDidDispose`. `activate()` registers the two commands; each posts `{ type: "variableShortcut", payload: { action } }` to the open panel (nothing when no panel is open). The webview applies the action to the focused variable field (see `docs/codebase-map/080-message-flow.md`).

**`ping` / `pong` heartbeat:** the very first branch of the dispatch table replies to `{ type: "ping" }` with `{ type: "pong" }` immediately, with no dependency on any business state or file I/O. It backs the independent connection-watchdog heartbeat in `media/connection-watchdog.js`, which detects a silently dropped connection and is deliberately never coupled to business message replies (see `docs/codebase-map/080-message-flow.md`).

**No `registerWebviewPanelSerializer` (intentional):** `runBox.openPanel` does not register a panel-revival serializer for `"runBoxPanel"`. VS Code's own webview-revival mechanism was tested and found unreliable across extension host restarts and window reloads on both VS Code 1.138.0 stable and 1.139.0-insider: a revived panel repeatedly got stuck as a permanently blank screen with an endless loading indicator instead of restoring correctly (tracked upstream at [microsoft/vscode#225410](https://github.com/microsoft/vscode/issues/225410), fixed by the still-unmerged [microsoft/vscode#226069](https://github.com/microsoft/vscode/pull/226069)). Without a serializer, VS Code does not persist the panel across a reload at all — the panel simply closes instead of coming back as an unrecoverable orphaned blank screen, and the user reopens it via the command/status bar/keybinding, which always creates a clean new panel through `setupPanel`. The `ping`/`pong` heartbeat above still covers the case where the panel's DOM survives a host restart while the extension side does not: it detects the dead connection and tells the user to close and reopen the panel, which is guaranteed to work since it always creates a brand-new panel.

**Re-asserting `targetPanel.webview.options` inside `setupPanel`:** kept as a cheap safety net even though there is currently no panel-revival path — `setupPanel` re-sets `targetPanel.webview.options = { enableScripts: true }` as its very first statement, before setting `webview.html`. This is a no-op today since it is already the same value set at creation time in `runBox.openPanel`, but protects against a silent regression (every `<script>` tag in the injected HTML being blocked) if a revival path is ever reintroduced, since a revived panel would not retain the original `enableScripts` option.

**`safePostMessage(targetPanel, message)`:** wraps every `targetPanel.webview.postMessage(...)` call made by `extension.js` itself (`collectAndPostState`'s `"state"` message, and the `ping` → `pong` heartbeat reply) in a `try/catch` that silently swallows the "Webview is disposed" error VS Code throws when the panel was closed while the call was still in flight (e.g. `collectAndPostState` was awaiting disk reads, or a `ping` arrived just as the panel was disposed). Without this, that error propagates as an unhandled rejection; enough of them in quick succession make VS Code judge the extension host unstable and force-restart it, killing every other open panel/session in the same window, not just the disposed one. `lib/handlers.js` has its own large set of `panel.webview.postMessage` calls after async I/O that are not yet wrapped this way — out of scope for this fix, tracked separately.

**Multi-root message handling in the dispatch table:**

- `setActiveWorkspaceFolder` — stores the user-selected folder path in `context.workspaceState` and calls `postState()` to refresh the webview.
- `saveCommandVariables`, `saveFavorites`, `openLocalDataFile` — before delegating to `lib/handlers.js`, the dispatch table reads `context.workspaceState.get("activeWorkspaceFolder")` and injects it as `activeFsPath` in the payload so handlers write to the correct `.vscode/` folder.

- `performAction` — `activeFsPath` comes from the webview payload directly (set by the run-confirm folder dropdown, not injected by the dispatch table). The dispatch table also injects `panelFsPath` (the panel's resolved active folder), used to resolve `${@workspaceFolder}`/`${@workspaceName}` when `activeFsPath` is absent (Use, Copy).
- `requestAutoVariables` — injects the panel's resolved active folder as `workspaceFolder` and delegates to `handleRequestAutoVariables`.

**VS Code setting:** `runBox.multiRootFolderResolution` controls how the active folder is resolved when the panel opens in a multi-root workspace. Values: `"remember"` (default — persists the user's last selection in `workspaceState`), `"followEditor"` (uses the active text editor's folder, falls back to `workspaceState`), `"alwaysFirst"` (always uses `workspaceFolders[0]`). Has no effect in single-folder workspaces.

### `lib/normalize.js`

**Pure data normalization.** No file I/O, no VS Code API.

| Export | Description |
| - | - |
| `sanitizeId(value)` | Trims and lowercases a string; returns `""` for non-strings |
| `sanitizeTitle(value)` | Trims whitespace from display title |
| `getDefaultCommandsData()` | Returns `{ version:1, categories:[], commands:[] }` |
| `normalizeCommandsData(input)` | Validates/normalizes raw commands JSON; deduplicates IDs |
| `normalizeVariablesSection(input)` | Normalizes the "variables" section to `{ commands:{} }` |
| `normalizeFavoritesSection(input)` | Normalizes the "favorites" section to `{ commandIds:[] }` |
| `normalizeDataFile(input)` | Normalizes the full unified data file via `DATA_SECTIONS` |
| `normalizeGroups(input)` | Normalizes groups array (string and object items) |
| `normalizeVariableMeta(input)` | Validates and normalizes `variableMeta`: Enum entries (`{ type: "enum", enumValues }`) and Toggle entries (`{ type: "toggle", value }`, value trimmed and non-empty) |
| `normalizeWorkspaceCommandsSection(input)` | Normalizes the "workspaceCommands" section — `{ workspaceId, groups, commands }` — the private "Current Workspace" pseudo-category content. Commands here have no `categoryId` field (implicitly belong to the single pseudo-category) and are validated similarly to `normalizeCommandsData`, minus the category check. |

`DATA_SECTIONS` is a registry object mapping each section name (`variables`, `favorites`, `workspaceCommands`) to its `{ default, normalize }` pair. `normalizeDataFile` walks this registry — it contains no section-specific validation logic itself. Adding a new section in the future requires only one new entry here plus a matching `readXxx`/`writeXxx` pair in `lib/storage.js`.

**Dependencies:** None.

---

### `lib/storage.js`

**All file I/O and path constants.** Single source of truth for data persistence.

| Export | Type | Description |
| - | :---: | - |
| `GLOBAL_DIR` | const | `~/.runbox/` |
| `GLOBAL_COMMANDS_FILE` | const | Path to `commands.json` |
| `GLOBAL_DATA_FILE` | const | Path to the unified `data.json` (holds both `variables` and `favorites` sections) |
| `GLOBAL_AUTO_VARIABLES_SETTINGS_FILE` | const | Path to `auto-variables-settings.json` |
| `fileExists(filePath)` | fn | Promise-based file existence check |
| `getFirstWorkspaceFolderPath()` | fn | Returns `fsPath` of the first open workspace folder, or `null`. Used as a fallback by all workspace-local functions. |
| `getAllWorkspaceFolders()` | fn | Returns all open workspace folders as `Array<{ name: string, fsPath: string }>`. Returns `[]` when no workspace is open. Used by `postState()` to send the full folder list to the webview. |
| `resolveActiveWorkspaceFolder(savedFsPath)` | fn | Resolves the workspace folder to use as the active one, taking into account the `runBox.multiRootFolderResolution` setting. **In single-folder workspaces always returns the only folder, ignoring all other logic.** In multi-root: `"remember"` → saved → editor → first; `"followEditor"` → editor → saved → first; `"alwaysFirst"` → always first. `savedFsPath` is the value previously stored in `context.workspaceState`. |
| `getWorkspaceDataFilePath(fsPath?)` | fn | Returns the `.vscode/runbox.data.json` path inside `fsPath` (or inside the first workspace folder if `fsPath` is omitted/null). Returns `null` if no workspace is open. |
| `ensureGlobalCommandsFile()` | fn | Creates global dir + default commands file if missing |
| `readCommandsData()` | fn | Reads + parses `commands.json`; falls back to default |
| `writeCommandsData(data)` | fn | Serializes commands data to the commands JSON file |
| `readDataFile(filePath)` | fn | Reads and normalizes the unified data file at `filePath`. The only function that reads the unified data file from disk. Returns normalized defaults on missing/invalid path or file. |
| `writeDataFile(filePath, data)` | fn | Normalizes and writes the unified data file to `filePath`. Together with `readModifyWriteDataFile` (same internal write primitive), the only way the unified data file is written to disk. Returns `wasCreated: boolean`. |
| `readWorkspaceVariables(fsPath?)` | fn | Reads the "variables" section of the workspace-local unified data file (or first folder if fsPath omitted) |
| `setWorkspaceCommandVariables(commandId, variables, fsPath?)` | fn | Replaces one command's Local variable values, merged into the freshest on-disk copy via `readModifyWriteDataFile` (private helper `applyCommandVariablesChange`), so values another VS Code window saved for other commands are preserved. An empty map deletes the entry; clearing in a missing file creates nothing. Returns `false` without writing when no workspace folder is open. Returns `wasCreated: boolean`. |
| `readGlobalVariables()` | fn | Reads the "variables" section of the global unified data file |
| `setGlobalCommandVariables(commandId, variables)` | fn | Same as `setWorkspaceCommandVariables`, against the global unified data file. Returns `wasCreated: boolean`. |
| `readAutoVariablesSettings()` | fn | Reads auto-variables settings; returns defaults on error |
| `writeAutoVariablesSettings(settings)` | fn | Writes auto-variables settings to disk |
| `readGlobalFavorites()` | fn | Reads the "favorites" section of the global unified data file; returns `[]` on error |
| `readWorkspaceFavorites(fsPath?)` | fn | Reads the "favorites" section of the workspace-local unified data file (or first folder if fsPath omitted); returns `[]` on error |
| `setGlobalFavorite(commandId, isFavorite)` | fn | Adds (`true`) or removes (`false`) one command in the "favorites" section of the global unified data file, merged into the freshest on-disk copy via `readModifyWriteDataFile` (private helper `applyFavoriteChange`), so favorites another VS Code window changed for other commands are preserved. Removing from a missing file creates nothing. Returns `wasCreated: boolean`. |
| `setWorkspaceFavorite(commandId, isFavorite, fsPath?)` | fn | Same as `setGlobalFavorite`, against the workspace-local unified data file. Returns `false` without writing when no workspace folder is open. Returns `wasCreated: boolean`. |
| `readWorkspaceId(fsPath)` | fn | Reads the `runBox.workspaceID` setting for the given folder without creating one. Returns `""` if unset or if `fsPath` is `null`. |
| `ensureWorkspaceId(fsPath)` | fn | Returns the existing `runBox.workspaceID`, or generates one via `crypto.randomUUID()` and persists it with `vscode.ConfigurationTarget.WorkspaceFolder` if none exists yet. Called only at the moment of an actual "Current Workspace" write (add group/command) — never merely on panel open. |
| `readWorkspaceCommandsSection(fsPath?)` | fn | Reads the "workspaceCommands" section of the workspace-local unified data file. Defensively returns an empty section (no groups/commands) if `runBox.workspaceID` is unset or does not match the `workspaceId` stamped inside the file — without deleting anything from disk. |
| `writeWorkspaceCommandsSection(input, fsPath?)` | fn | **Full-section overwrite.** Writes the "workspaceCommands" section via read-modify-write, preserving "variables"/"favorites". Only appropriate for bulk replacements (e.g. AI bulk insert); any single add/rename/delete/reorder must use `applyWorkspaceCommandsOperation` instead. |
| `applyWorkspaceCommandsOperation(op, fsPath?)` | fn | Applies a single surgical mutation to the "workspaceCommands" section (`addGroup`, `renameGroup`, `deleteGroup`, `addCommand`, `updateCommand`, `deleteCommand`, `reorderCommands`, `recordRun`, `clearRecent`). `recordRun { commandId, ranAt }` sets `lastRunAt` and increments `runCount` on one command; `clearRecent` removes both fields from every command. Reads the freshest on-disk copy immediately before mutating, so a change written moments earlier by another VS Code window is preserved instead of being erased. |
| `applyCommandsDataOperation(op)` | fn | Same surgical-mutation model, but against the global `commands.json` (`addCategory`, `renameCategory`, `deleteCategory`, `addGroup`, `renameGroup`, `deleteGroup`, `addCommand`, `updateCommand`, `deleteCommand`, `reorderCommands`, `recordRun`, `clearRecent`). `commands.json` is shared across **every** VS Code window regardless of project, so this is the primary defense against cross-project data loss for regular categories. |

**Dependencies:** `fs/promises`, `os`, `path`, `crypto`, `vscode`, `lib/normalize.js`.

#### Write Safety: Serialization, Atomicity, Concurrency

All persisted JSON writes funnel through:

- **`enqueueWrite(filePath, fn)`** — a per-file-path `Promise` queue so two writes to the same file from this extension host never run concurrently (VS Code's `onDidReceiveMessage` does not serialize async handlers).
- **`atomicWriteFile(filePath, content)`** — writes to a temp sibling file then `fs.rename()`s it into place; `rename` is atomic at the OS level, so the target is always either fully old or fully new content, never a corrupted partial write.
- **`backupFile(filePath)`** — copies the current valid content to a `.bak` sibling before overwriting. `readDataFile`/`readCommandsData` recover from `.bak` (and warn the user) if the main file is ever found corrupted.
- **`readModifyWriteDataFile(filePath, mutateFn)`** — the transaction behind `applyWorkspaceCommandsOperation`, `setWorkspaceCommandVariables`/`setGlobalCommandVariables`, and `setGlobalFavorite`/`setWorkspaceFavorite`: reads the freshest on-disk copy of the unified data file, mutates in place, writes back, all serialized as one unit via `enqueueWrite`. `applyCommandsDataOperation` follows the same pattern for `commands.json`.

This closes two failure modes: (1) corrupted JSON from overlapping writes to the same file, and (2) cross-window data loss, where a second VS Code window saving its own stale in-memory snapshot would silently erase changes another window wrote moments earlier. (2) is solved by the webview sending only the change itself rather than a full section snapshot, applied against a fresh disk read taken at write time: one operation (`{ type, ... }` via `applyOperation`), one command's variable values (`{ commandId, local, global }` via `saveCommandVariables`), or one command's favorite membership (`{ commandId, global?, local? }` via `saveFavorites`).

#### Cross-Window Live Refresh (File Watchers)

`extension.js` watches every global file the panel state is built from — `GLOBAL_COMMANDS_FILE`, `GLOBAL_DATA_FILE` (Global variables and Global favorites), and `GLOBAL_AUTO_VARIABLES_SETTINGS_FILE` — with one watcher per file, each wrapped in a `RelativePattern` rooted at `GLOBAL_DIR` (a plain absolute path outside any workspace folder would fall back to Node's raw `fs.watch` tracking the file by inode, which silently stops firing after the first `atomicWriteFile` rename replaces that inode), plus each open workspace folder's `runbox.data.json` (rebuilt on `onDidChangeWorkspaceFolders`) via `vscode.workspace.createFileSystemWatcher`. Any change/create/delete calls `postState(panel)` to refresh the open panel with the latest disk content. This is safe because `state.data`/`state.workspaceCommands` are pure disk mirrors, while an in-progress "Add/Edit Command" form edit lives in the separate `commandFormBuffer` working copy that `hydrateState()` never touches — so external changes never discard unsaved keystrokes in an open edit form.

`postState()` itself is serialized+coalesced (not called directly — see the `postStateInFlight`/`postStateRerunQueued` closure in `extension.js`): a single logical change (e.g. `handleSaveCommandMove` writing two separate files) can trigger `postState()` from multiple independent sources in quick succession — the handler's own explicit call plus one file-watcher callback per file it wrote. Since each call independently re-reads disk before posting to the webview, running them concurrently would be a race where whichever finishes last "wins" regardless of which reflects the most complete data. At most one `collectAndPostState()` runs at a time, with at most one pending re-run queued (never a growing backlog).

#### Edit-Edit Conflict Detection

`updateCommand` operations may include an `expectedFingerprint` (computed via `computeCommandFingerprint()` — implemented identically in `lib/normalize.js` and `media/utils.js` — from the command object exactly as it was when the "Edit Command" form opened). `applyWorkspaceCommandsOperation`/`applyCommandsDataOperation` compare this against the fingerprint of the freshest on-disk copy of that same command before writing; a mismatch means another VS Code window saved a change to this exact command in between, so the write is aborted (no data is overwritten) and a `{ conflict: { currentCommand } }` result is returned instead. `handleApplyOperation` (`lib/handlers.js`) forwards this as `applyOperationResult` with `conflict: true` and deliberately does **not** call `postState()` in this case, since the user still has a pending choice to make. The webview shows `editConflictState`'s modal (`renderEditConflictModal()`/`bindEditConflictModalEvents()`, `media/modals/command-form.js`) with two options: "Overwrite anyway" (resubmits `editConflictState.pendingCommand` without a fingerprint, forcing the write) or "Discard my changes" (sends `requestState` to reload the authoritative disk content). This only applies to `updateCommand` — add/delete/reorder operations have no equivalent "same item, conflicting content" scenario and cannot be resolved by any automatic merge.

---

### `lib/terminal.js`

**Terminal shell resolution and lifecycle management.**

| Export | Description |
| - | - |
| `fixShellPath(rawPath)` | Replaces `\Sysnative\` with `\System32\` on Windows |
| `getGitBashCandidates(env, gitExePath?)` | Pure. Lists the Windows `bash.exe` locations for the "Git Bash" profile source in lookup order: the install derived from `git.exe` on PATH, then `ProgramW6432`/`ProgramFiles`/`ProgramFiles(x86)`, then `%LOCALAPPDATA%\\Programs`, then scoop installs. |
| `resolveSourceProfilePath(source)` | Resolves shell path from a VS Code profile source name. For "Git Bash" it returns the first existing path from `getGitBashCandidates`. |
| `getTerminalProfiles()` | Reads terminal profiles from VS Code settings. Each returned profile includes a `shellType` field (see `detectShellType` below), used to match profiles against a command's `targetShell`. |
| `getOrCreateTerminal(shellPath, shellName, cwd?)` | Async. Returns an **idle** terminal named `RunBox (<profile>)` (or `RunBox`) whose `creationOptions.cwd` equals `cwd`, or creates one when none qualifies. Candidates are checked in order via `pickIdleTerminal`; a busy, exited, or undeterminable terminal is skipped, so text is never sent to a terminal occupied by a long-running process (e.g. a dev server). Terminals therefore only accumulate up to the number of commands running at the same time. Used by `handlePerformAction`, which passes the workspace folder selected in the run-confirm modal as `cwd`. |
| `initTerminalTracking(context)` | Registers `onDidStartTerminalShellExecution`, `onDidEndTerminalShellExecution` and `onDidCloseTerminal` listeners (shell integration API, VS Code 1.93+; skipped when absent) that maintain the `runningTerminals` and `provenTerminals` sets. Called once from `activate()` in `extension.js`; disposal clears both sets. |
| `pickIdleTerminal(candidates, readSnapshot)` | Returns the first candidate that is verifiably idle, or `undefined`. Builds each terminal's signals and asks `classifyTerminalBusy`; only when the verdict is `unknown` does it resolve `terminal.processId` (2 s timeout) and read the process snapshot, at most once per call. |
| `classifyTerminalBusy(signals)` | Pure decision function over `{ exited, running, integrationTrusted, processBusy }`. Returns `"busy"` (exited, or a shell-integration execution is running), `"idle"` (shell integration is trusted, or the process tree shows no command), or `"unknown"` (no usable signal; callers treat it as busy). Shell integration is trusted only for a terminal with an observed execution that finished (`provenTerminals`) and a defined `shellIntegration`. |
| `isShellProcessBusy(shellPid, processes, platform?)` | Pure process-tree check: `true` when the shell has any descendant other than `conhost`/`OpenConsole`, `false` when it has none, `null` when the shell is missing from the snapshot or is `wsl` (Linux processes are invisible to the Windows process table). On Windows, a single `bash` descendant of Git Bash's `bin\bash.exe` launcher counts as idle. |

Internal helper `readProcessSnapshot()` returns `{ pid, ppid, name }[]` for the host (`Get-CimInstance Win32_Process` on Windows, `/proc/*/stat` on Linux, `ps` on macOS), or `null` on failure.
| `detectShellType(shellPath)` | Classifies a shell executable path into a standardized identifier: `"pwsh"` (PowerShell 7+), `"powershell"` (Windows PowerShell 5.1), `"cmd"`, `"bash"`, `"wsl"`, `"zsh"`, `"sh"`, or `null` if unrecognized. See "Target Shell System" below. |

**Dependencies:** `vscode`, `fs`, `path`, `child_process` (`execFile`, process snapshot only), `util`.

---

### `lib/handlers.js`

**All webview message handler functions.** Each handler receives `panel` + `payload` (+ `postState` when a re-render is needed after saving).

`handleSaveCommandVariables` accepts `{ commandId, local, global }` — one command's Local and Global values, each saved to its own file without one overwriting the other, and without touching other commands' entries.

**Multi-root `activeFsPath` convention:** handlers that write to `.vscode/` files (`handleSaveCommandVariables`, `handlePerformAction`, `handleSaveFavorites`, `openLocalDataFile`) read `payload.activeFsPath` (or accept it as a parameter) to determine which workspace folder's `.vscode/` directory to target. When `activeFsPath` is absent or `null`, they fall back to `getFirstWorkspaceFolderPath()`. This value is injected by the dispatch table in `extension.js` for panel-level actions, and comes from the webview payload directly for run-confirm execution actions.

| Export | Message Type | Description |
| - | - | - |
| `handleSaveCommandsData(panel, payload, postState)` | `saveData` | Normalizes and saves commands; posts `saveResult` |
| `handleSaveCommandVariables(panel, payload)` | `saveCommandVariables` | Replaces one command's Local/Global values via `setWorkspaceCommandVariables`/`setGlobalCommandVariables`; rejects a missing `commandId`; reads `payload.activeFsPath` to write to the correct workspace folder; posts `saveVariablesResult` with `commandId` and both variable sections read fresh from disk |
| `handlePerformAction(panel, payload, postState)` | `performAction` | Runs copy/run/use action; for all three actions resolves remaining `${@name}` tokens at execution time with `resolveAutoVariables` (folder: `payload.activeFsPath`, else `payload.panelFsPath`, else the first folder); opens the terminal with `cwd` = `payload.activeFsPath`; for run/use, records the run (`recordRun` op) in whichever file owns the command — `commands.json` via `applyCommandsDataOperation`, otherwise the "Current Workspace" section via `applyWorkspaceCommandsOperation` (the workspace data file is never written for a command it does not hold); posts `actionResult` |
| `handleClearRecent(panel, payload, postState)` | `clearRecent` | Clears the run history of every command in `commands.json` and, only when it holds run history, in the "Current Workspace" section (`clearRecent` op on each); calls `postState`, then posts `applyOperationResult` |
| `handleOpenExternalUrl(payload)` | `openExternalUrl` | Opens URL via `vscode.env.openExternal` |
| `handlePickFile(panel, payload, context)` | `pickFile` | Shows a native `showSaveDialog` (accepts any path, existing or not, with no validation; nothing is written), defaulting to the folder of the last file picked in this VS Code window (`context.workspaceState.get("lastPickFileDir")`); saves the picked file's folder back to `workspaceState` for next time; posts `pickFileResult` with the selected `fsPath` (or nothing if cancelled) |
| `openGlobalCommandsFile()` | `openCommandsFile` | Ensures + opens `commands.json` in VS Code editor |
| `openGlobalDataFile()` | `openGlobalDataFile` | Opens global unified data file (prompts to create if missing) |
| `openLocalDataFile(activeFsPath?)` | `openLocalDataFile` | Opens workspace unified data file for the given folder (or first folder if omitted); prompts to create if missing |
| `handleAiGetSettings(panel, context)` | `aiGetSettings` | Reads AI secrets + provider config; posts `aiSettingsResult` |
| `handleAiSaveSettings(panel, context, payload)` | `aiSaveSettings` | Saves API key to `SecretStorage`; posts `aiSaveSettingsResult` |
| `handleAiGenerate(panel, context, payload)` | `aiGenerate` | Aborts any previous generation for the panel, then calls `generateWithAI` with the payload's `shellName`/`shellPath`, the `runBox.aiGenerateLanguage` setting, and a per-panel `AbortController` signal; posts `aiGenerateProgress` during full-mode generation and one final `aiGenerateResult` (`{ success, result }` or `{ success: false, message }`). An aborted generation posts nothing. |
| `handleAiCancelGenerate(panel)` | `aiCancelGenerate` | Aborts the panel's in-flight generation. Also called from `onDidDispose` in `extension.js` so a closed panel stops consuming quota. |
| `handleAiInsert(panel, payload, postState)` | `aiInsert` | Merges AI-generated commands; posts `aiInsertResult` |
| `handleSaveWorkspaceCommandsData(panel, payload, postState)` | `saveWorkspaceCommandsData` | **Full-section overwrite** of the "Current Workspace" pseudo-category via `writeWorkspaceCommandsSection`; posts `saveWorkspaceCommandsDataResult`. Only used for bulk replacements — single add/rename/delete/reorder actions use `applyOperation` instead (see below). |
| `handleApplyOperation(panel, payload, postState)` | `applyOperation` | Rejects `addCategory`/`addGroup`/`addCommand` when the new entity's ID does not match the entity ID format (`isValidEntityId`, `lib/ids.js`); the storage layer additionally rejects an ID already in use. Applies one surgical mutation (`op.type`: add/rename/delete one category, group, or command, or reorder) to either `commands.json` (`scope: "global"`) or the workspace-local "Current Workspace" section (`scope: "workspace"`), via `applyCommandsDataOperation`/`applyWorkspaceCommandsOperation` (`lib/storage.js`) — read-modify-write against the freshest on-disk copy, safe against multi-window data loss. For `updateCommand` with an `expectedFingerprint` that no longer matches the on-disk command (another window edited it in the meantime), aborts without writing and posts `applyOperationResult` with `{ conflict: true, currentCommand }` instead of calling `postState`. Otherwise posts `{ success: true/false }`. |
| `handleSaveCommandMove(panel, payload, postState)` | `saveCommandMove` | Moves a single command between a regular category (`commands.json`) and "Current Workspace" (`runbox.data.json`) as two surgical operations (delete from source, add to destination) via `applyCommandsDataOperation`/`applyWorkspaceCommandsOperation` — never a full-file snapshot overwrite of either file; posts `saveResult`. |
| `handleAiInsertWorkspace(panel, payload, postState)` | `aiInsertWorkspace` | Merges AI-generated commands (and, for `full` mode, groups) into `workspaceCommands` instead of a regular category; posts `aiInsertResult` |
| `handleSaveAutoVariablesSettings(panel, payload, postState)` | `saveAutoVariablesSettings` | Saves auto-variables settings; posts result |
| `handleRequestAutoVariables(panel, payload)` | `requestAutoVariables` | Computes auto variable values at this moment for `payload.workspaceFolder`; posts `autoVariablesResult` with `{ requestId, autoVariables }` (ignored when `requestId` is missing) |
| `handleSaveFavorites(panel, payload)` | `saveFavorites` | Applies one command's favorite change (`{ commandId, global?: boolean, local?: boolean }`; an omitted scope is left untouched) via `setGlobalFavorite`/`setWorkspaceFavorite`; rejects a missing `commandId`; posts `saveFavoritesResult` with both lists read fresh from disk |
| `handleAiListModels(panel, context, payload)` | `aiListModels` | Fetches model list for one provider using its saved API key; posts `aiListModelsResult` |
| `handleAiRefreshAllModels(panel, context)` | `aiRefreshAllModels` | Fetches model lists for **all** providers that have a saved key in parallel (`Promise.allSettled`); posts one `aiListModelsResult` per provider |
| `handleAiExplain(panel, context, payload)` | `aiExplain` | Calls `explainWithAI` with the provider/model and the language from `payload.language` (validated through `resolveAiOutputLanguage`) or, when absent, the `runBox.aiExplainLanguage` setting; passes a per-panel `AbortController` signal (a newer request aborts the previous one); posts `aiExplainResult` with a raw Markdown string and the request's `requestId`. An aborted request posts nothing. |
| `handleAiCancelExplain(panel)` | `aiCancelExplain` | Aborts the panel's in-flight explanation. Also called from `onDidDispose` in `extension.js`. |
| `handleAiCheckConnection(panel, context, payload)` | `aiCheckConnection` | Wraps `checkProviderConnection` in a `vscode.window.withProgress` notification; posts `aiCheckConnectionResult` with `{ success, providerName, serviceName, modelId, responseTimeMs }` or `{ success:false, message }` |
| `handleAiCheckRateLimits(panel, context, payload)` | `aiCheckRateLimits` | If the provider's `hasApiRateLimits` is `false`, responds immediately with `{ supported:false, serviceName, rateLimitsUrl }` — no network call, no progress notification. Otherwise wraps `checkProviderRateLimits` in `vscode.window.withProgress`; posts `aiCheckRateLimitsResult` with `{ supported:true, serviceName, modelId, limits }` |

**Local data file creation notice:** `setWorkspaceCommandVariables` and `setWorkspaceFavorite` (in `lib/storage.js`) return `wasCreated: boolean`. When `handleSaveCommandVariables` or `handleSaveFavorites` receive `wasCreated === true` from a workspace-local write, they call the private helper `notifyLocalDataFileCreated(activeFsPath)`, which shows a one-time `vscode.window.showInformationMessage` with the text `Created file "<dir>/runbox.data.json". You can change this location anytime in workspace settings.` and an "Open Settings" action that jumps to `runBox.localWorkspaceFilesPath`. This call is not awaited by its callers so it never delays the response sent back to the webview. It never fires for the global data file. `handlePerformAction` never triggers this notice because it no longer writes variables to disk (see its own doc entry below).

**Dependencies:** `lib/storage.js`, `lib/normalize.js`, `lib/terminal.js`, `lib/auto-variables.js`, `lib/ids.js`, `lib/ai/factory.js`, `lib/ai/providers-config.js`, `lib/ai/languages.js`, `vscode`.

### `lib/ids.js`

Entity ID format for categories, groups, and commands: 12 lowercase hex characters from 6 cryptographically random bytes.

| Export | Kind | Purpose |
| - | - | - |
| `generateEntityId()` | fn | New ID via `crypto.randomBytes(6)`; used for AI-generated categories, groups, and commands. |
| `isValidEntityId(id)` | fn | `true` when `id` matches `ENTITY_ID_PATTERN`. |
| `ENTITY_ID_PATTERN` | const | `/^[0-9a-f]{12}$/` |

The webview generates IDs for entities the user creates with `generateEntityId()` in `media/utils.js` (same format, via `crypto.getRandomValues`) so it can render them before the save completes. The extension is the authority: `handleApplyOperation` rejects a new entity whose ID does not match the format, and the `add*` cases of `applyCommandsDataOperation`/`applyWorkspaceCommandsOperation` reject an ID already in use (`assertIdNotTaken`). IDs stored before this format are never re-validated; moving an existing command (`handleSaveCommandMove`) skips the format check.

### "Current Workspace" Pseudo-Category

A fixed, non-deletable entry — `CURRENT_WORKSPACE_CATEGORY_ID = "__current_workspace__"` (defined in `media/state.js`) — that always appears first in both the Categories panel and the Commands Browser dropdown whenever a workspace folder is open, regardless of whether any real category exists. It holds commands and groups private to this one workspace folder; they are never written to the shared global `commands.json` and never appear in any other project.

- **Storage:** lives in the `workspaceCommands` section of the workspace-local `runbox.data.json` (`{ workspaceId, groups, commands }`). Commands in this section have no `categoryId` field.
- **Linking ID:** `runBox.workspaceID` (a `resource`-scoped VS Code setting, so each folder in a multi-root workspace gets an independent value) is generated via `crypto.randomUUID()` only at the moment of the _first write_ (adding a group or a command) — never merely by opening the panel. `readWorkspaceCommandsSection()` defensively returns an empty section if the setting is unset or does not match the `workspaceId` stamped inside the file.
- **Webview access:** `state.workspaceId` and `state.workspaceCommands` (hydrated in `hydrateState()`, `media/render.js`). `getSelectedCategory()` (`media/utils.js`) returns a synthetic category object (`{ id: CURRENT_WORKSPACE_CATEGORY_ID, title: "Current Workspace", groups, isCurrentWorkspace: true }`) when this pseudo-category is selected, so `getSelectedCategoryGroups()`/`getVisibleCommands()` resolve generically without special-casing at every call site.
- **Helpers (`media/utils.js`):** `isCurrentWorkspaceCategory(categoryId)`, `isWorkspaceCommand(commandId)`, `findCommandById(commandId)` (searches both `state.data.commands` and `state.workspaceCommands.commands` — used by every action button binding since a command being acted on may belong to either source), `persistWorkspaceCommandsThenRender(successMessage?)` (mirrors `persistDataThenRender`, posts `saveWorkspaceCommandsData`).
- **Add/Edit Command form:** `commandFormBuffer.categoryId` can hold `CURRENT_WORKSPACE_CATEGORY_ID`. `submitEditCommand()` supports **moving** a command between "Current Workspace" and a regular category — it removes the command from its old array and pushes it into the new one, then persists the move as a single `saveCommandMove` message (payload `{ command, direction: "toWorkspace"|"toGlobal" }`) via `persistCommandMoveThenRender(command, direction, successMessage?)` (`media/utils.js`), handled by `handleSaveCommandMove` (`lib/handlers.js`). The extension applies the move as two surgical operations — delete from the source file, add to the destination file — each via `applyCommandsDataOperation()`/`applyWorkspaceCommandsOperation()` (`lib/storage.js`), which read-modify-write against the freshest on-disk copy of each file rather than overwriting either file with a full in-memory snapshot. Moving a command out of a regular category into "Current Workspace" also strips it from Global favorites (see below) via a separate, unrelated `saveFavorites` message — that one is safe to send independently since it does not touch the same two files.
- **Favorites restriction:** commands under "Current Workspace" can only ever be **Local Workspace** favorites — the Global option/shortcuts (`Ctrl+Click`, `Ctrl+Right-Click`, `Ctrl+Shift+*`) are hidden or ignored for them in `renderActionsCell()`, the Manage Favorites modal (`renderFavoriteModal()`), and the click/contextmenu handlers in `media/tabs/commands.js`.
- **Variable scope restriction:** `renderToggleSwitch3()` (`media/modals/run-confirm.js`) disables (greys out, does not hide) the "Global" scope button when its `isWorkspaceCmd` parameter is `true`, since a Global value would be written to a file no other project can ever read back for that command.
- **AI Generate/Insert:** works identically to regular categories. `aiState.categoryId` may hold `CURRENT_WORKSPACE_CATEGORY_ID`; the Insert button (`media/modals/ai-generate.js`) routes to the `aiInsertWorkspace` message instead of `aiInsert` when detected, handled by `handleAiInsertWorkspace` (`lib/handlers.js`).

---

### `lib/auto-variables.js`

**Auto-variable resolution.** Auto variables are written as `${@name}` (`AUTO_VARIABLE_TOKEN_PATTERN = /\$\{@([a-zA-Z0-9_]+)\}/g`), a namespace separate from user variables `${name}`, so user variables may use any name (including `date`, `workspaceFolder`). Variables: `workspaceFolder`, `workspaceName`, `username`, `date` (`DATE_FORMATS`), `time` (`TIME_FORMATS`: `HH mm ss`, `HH mm`, `hh mm ss A`, `hh mm A` joined by each separator `-`, `:`, `.`, `_`, or none; default `HH-mm-ss`). All variables are always active (no enable/disable). Each `AUTO_VARIABLES` entry is `{ name, label, description, resolve(context, config, now), configOptions?, defaultFormat? }`; adding an entry needs no change elsewhere. `formatDateTimePattern(format, now)` formats in a single pass. A saved format not in `configOptions` falls back to `defaultFormat`. The settings file stores `{ varName: { config: { format } } }`.

| Export | Description |
| - | - |
| `resolveAutoVariables(template, context, userSettings, now?)` | Replaces every known `${@name}` token (`context = { workspaceFolder }`); unknown `${@name}` tokens and all `${name}` tokens are left as-is |
| `buildAutoVariablesPayload(context, userSettings, now?)` | Builds the webview payload: `Array<{ name, token, label, description, configurable, config, currentValue, configOptions }>` |

**Dependencies:** `os`, `path` (Node.js built-ins).

---

## AI Subsystem — `lib/ai/`

| File | Purpose |
| - | - |
| `lib/ai/providers-config.js` | **SINGLE SOURCE OF TRUTH** — metadata for all AI providers (name, displayLabel, URL, setup steps, per-provider `models[]` array with `modelId`, `modelLabel`, `free`, `modelIdExcludeKeywords` — substring keywords used to filter out non-chat models (e.g. `"embed"`, `"tts"`), and `modelIdExcludeExact` — specific model IDs to exclude that cannot be caught by keywords (e.g. dot-vs-hyphen aliases). Also defines `hasApiRateLimits: boolean` and `rateLimitsUrl: string` per provider — `hasApiRateLimits` indicates whether the provider exposes rate limit info via response headers; `rateLimitsUrl` is the provider's own account/usage page shown to the user when it does not. Edit this first when adding a new provider. |
| `lib/ai/factory.js` | `generateWithAI(options)` — main entry point for command generation (`mode`, `language`, `shellName?`, `shellPath?`, `signal?`, `onProgress?`); delegates to `lib/ai/generation.js` and returns `{ mode: "full", category, commands, warnings }` or `{ mode: "single", command }`. Logs every request attempt via `logAiInteraction`. `explainWithAI(options)` — entry point for CLI command explanation in `options.language`; throws a fixed English error when the model returns `INVALID_COMMAND_CODE`. `createProvider(name, key, modelId)` — instantiates the correct provider class. `listModelsForProvider(providerName, apiKey)` — calls the provider's `listModels()` then applies a 4-step pipeline: keyword filter, exact-ID exclusion, deduplication, and dated-alias removal. Edit to register new providers. |
| `lib/ai/generation.js` | Provider-independent generation. **Full mode** (two stages): `generateFullCategory()` sends one outline request (category name, group names, raw command strings), then one details request per group (`DETAILS_CONCURRENCY` in flight) that returns title/description/helpUrl/variables keyed by command `index`; merges them with local IDs (`lib/ids.js`) and reports `onProgress` events: `{ stage: "outline" }`, then `{ stage: "groups", groups: [{ name, commands }] }` once the outline is validated, then `{ stage: "details", done, total, index, status: "active"|"done"|"failed" }` per group. A group whose details fail after the retry is skipped and reported in `warnings`; if every group fails, the first error is thrown. **Single mode**: `generateSingleCommand()` sends one request (command + details); the category and group are never sent to the model and are applied locally. Pure validators (`validateOutline` — enforces the hard limits by dropping excess, removes duplicates and multi-line commands, and cleans category/group names with the internal `sanitizeName`: removes every character outside letters, numbers, spaces, and `- _ . & + # / ( ) :` (same set as `media/name-rules.js`), collapses spaces, and treats a name without a letter or number as empty; the 40-character limit is only stated to the model, never enforced; `validateDetails` — requires every index exactly once; `validateSingle`; `toVariableMeta` — converts `variables[]` to `variableMeta` and drops placeholders absent from the command; `normalizeHelpUrl` — absolute http(s) only). |
| `lib/ai/structured-output.js` | Shared JSON handling for all providers. `requestJson(provider, request, validate, onAttempt?)` calls `provider.completeJson()`, then: truncated response → `AiTruncatedError` (no retry); invalid JSON or `AiInvalidResponseError` from `validate` → one retry, then the error; any other error (network, auth, abort, `AiRejectedRequestError`) → thrown immediately. `buildSchemaAppendix(schema)` — schema text appended to the system instruction by providers without native structured output. `parseJsonObject(text)` tolerates code fences. `AiRejectedRequestError` carries the standard message `This is not a valid request.` |
| `lib/ai/schemas.js` | Hard limits `MAX_GROUPS_PER_CATEGORY` (12) and `MAX_COMMANDS_PER_GROUP` (15), enforced in code by `validateOutline` and stated in the outline instruction; `DETAILS_CONCURRENCY` (3). Schemas `SCHEMA_OUTLINE` (`valid`, `categoryName`, `groups[{ name, commands[] }]`), `SCHEMA_DETAILS` (`items[{ index, title, description, helpUrl, variables[] }]`), and `SCHEMA_SINGLE` (`valid`, `command`, plus the same details fields). Every schema uses fixed keys only, so the same schema works for every provider including Gemini; `variables` is an array of `{ name, values[{ title, value, description }] }`. `addAdditionalPropertiesFalse()` prepares a schema for OpenAI strict mode. |
| `lib/ai/systemInstruction.js` | Builds every system instruction from shared rule blocks (command rules, validity rule, details rules), so each rule is written once: `buildOutlineInstruction()`, `buildDetailsInstruction(language)`, `buildSingleInstruction(language)`, `buildShellContext(shellName)`, and `buildExplainInstruction(language)` (Markdown sections Core Purpose, Command Breakdown, Practical Examples, Notes & Warnings — emoji kept, titles and text written in `language`; strict allowed-elements list). Category and group names are always English, at most 40 characters, and limited to letters, numbers, spaces, and `- _ . & + # / ( ) :` (one instruction line in the outline instruction); titles, descriptions, and enum value labels follow `language`; commands, placeholder names, and values are never translated. Exports `INVALID_COMMAND_CODE`, the exact reply the explainer returns for non-command input. |
| `lib/ai/languages.js` | `AI_OUTPUT_LANGUAGES` — the closed list behind the `runBox.aiGenerateLanguage` and `runBox.aiExplainLanguage` settings (each must match its `enum` in `package.json`); `resolveAiOutputLanguage(value)` returns the value when listed, otherwise `"English"`. |
| `lib/ai/debugLogger.js` | Debug logging utility for AI requests/responses |
| `lib/ai/providers/*.js` (all) | Each provider implements `completeJson({ system, prompt, schema, schemaName, signal })` → `{ text, truncated }`, where `truncated` reflects the provider's own output-limit stop reason (`length` / `model_length`, `max_tokens`, `MAX_TOKENS`). OpenAI uses strict `json_schema`, Gemini uses `responseSchema`; the others use `json_object` mode or plain text with `buildSchemaAppendix()`. Anthropic is the only provider that requires `max_tokens` and sends 8192 for JSON requests. `signal` cancels the HTTP request (`abortSignal` for Cohere). |
| `lib/ai/providers/gemini.js` | Google Gemini implementation |
| `lib/ai/providers/openai.js` | OpenAI ChatGPT implementation |
| `lib/ai/providers/anthropic.js` | Anthropic Claude implementation |
| `lib/ai/providers/deepseek.js` | DeepSeek implementation (OpenAI-compatible, `api.deepseek.com/v1`) |
| `lib/ai/providers/groq.js` | Groq implementation (`groq-sdk`) |
| `lib/ai/providers/mistral.js` | Mistral AI implementation (`@mistralai/mistralai`) |
| `lib/ai/providers/cohere.js` | Cohere implementation (`cohere-ai`) |
| `lib/ai/providers/stepfun.js` | StepFun implementation (OpenAI-compatible, `api.stepfun.ai/v1`) |

---

## Extension Side — Dependency Graph

```
extension.js
  └── lib/handlers.js
        ├── lib/storage.js
        │     └── lib/normalize.js
        ├── lib/terminal.js
        ├── lib/auto-variables.js
        ├── lib/ids.js
        ├── lib/ai/languages.js
        └── lib/ai/factory.js
              ├── lib/ai/providers-config.js
              ├── lib/ai/providers/*.js
              │     └── lib/ai/structured-output.js
              ├── lib/ai/systemInstruction.js
              │     └── lib/ai/schemas.js
              └── lib/ai/generation.js
                    ├── lib/ai/schemas.js
                    ├── lib/ai/systemInstruction.js
                    ├── lib/ai/structured-output.js
                    ├── lib/ids.js
                    └── lib/normalize.js
```

---

## Webview Side — File Map

All files share the **same `window` global scope** — loaded as ordered `<script>` tags. A function declared in an earlier file is available to all later files.

| Load Order | File | Purpose | Key Globals Declared |
| - | - | - | - |
| 1 | `media/state.js` | All mutable UI state + app data received from extension. `uiState.columnVisibility` (Description and Groups columns) and `uiState.actionButtonsVisibility` (Favorite, Insert, Copy and Explain row buttons) are restored from `localStorage` (keys `columnVisibility` and `actionButtonsVisibility`) and written back when the Commands tab "Show/Hide Columns" dropdown changes. `state.workspaceFolders` holds `Array<{ name, fsPath }>` received from the extension — populated only in multi-root workspaces. The Search tab keeps its transient state in `uiState` (`searchOpen`, `searchQuery`, `searchCategoryId`, `searchReturnTab`, `searchSelectedCommandRowId`); none of it is persisted and it starts empty every time the tab opens. `aiState.modelsLoading` is `true` while the model list is being fetched from the API; set to `false` when the fetch completes or when no API key is saved for the selected provider. | `vscode`, `RUNBOX_EMPTY_VALUE`, `RUNBOX_TOGGLE_ON`, `uiState`, `aiState`, `state`, `variableInputState`, `runConfirmState`, `aiExplainState`, `aiExplainLanguageState` |
| 2 | `media/icons.js` | All inline SVG icon strings. Includes `icons.folder` (used by the workspace selector bar in multi-root mode), `icons.search` (header search button and Search tab) and `icons.chevronUp` / `icons.chevronDown` (previous/next result buttons). | `icons` |
| 3 | `media/utils.js` | Pure utilities + custom select component system + scope draft helpers + actions cell renderer + row selection + notice system + template syntax highlighting + category/group/command helpers + favorites helpers + persist helpers + time helpers | `escapeHtml`, `escapeAttr`, `escapeRegExp`, `isModKeyPressed` (⌘ on macOS, Ctrl elsewhere), `IS_MAC_PLATFORM`, `MOD_KEY_LABEL`, `applyVariableShortcut`, `reportVariableFieldFocus`, `timeAgo`, `formatDateTime`, `generateEntityId`, `collectVariables` (user `${name}` variables only), `AUTO_VARIABLE_TOKEN_PATTERN` (`${@name}` auto variable tokens), `hasAutoVariables`, `mapAutoVariableValues`, `getAutoVariablePreviewValues`, `substituteAutoVariables`, `requestRunConfirmAutoValues` (posts `requestAutoVariables` so the Run Confirm modal shows and runs values computed when it opens; Run stays disabled until `autoVariablesResult` arrives for a command with `${@name}` tokens), `getMissingVariables`, `resolveCommandTemplate(command, autoValues?)` (keeps `${@name}` tokens for the extension unless `autoValues` is given), `wrapVariableTokensHtml`, `resolveGroupTitle`, `getCommandLocalDraft`, `getCommandGlobalDraft`, `getCommandSessionDraft`, `getCommandDraft`, `getCommandRemember`, `buildCommandVariablesPayload`, `updateScopeIndicatorDots`, `setSelectedCategory`, `getSelectedCategory`, `getSelectedCategoryGroups`, `getVisibleCommands`, `getEditingCommand`, `getCommandCatGroupLabel` (the "Category / Group" text of the Cat/Group column, shared by the Favorites and Search tables), `highlightTemplateHtml`, `highlightResolvedHtml`, `autoResizeTextarea`, `updateTemplateHighlight`, `insertTextAtCursor` (inserts text at a textarea caret via the native `insertText` edit so Ctrl+Z history is kept; falls back to `setRangeText`), `showNotice`, `showError`, `paintNotice`, `selectCommandRow`, `scrollToAndHighlight`, `captureTableScroll` / `restoreTableScroll` (keep the `.table-scroll` position across re-renders of the same table view; the view key is stamped on the element as `data-view-key`), `computeEdgeScrollDelta` (drag auto-scroll speed near the scroll-area edges), `bindCmdTitleLinks`, `isInFavorites`, `getFavoriteScope`, `persistFavorites`, `persistDataThenRender`, `persistCommandVariables`, `renderActionsCell`, `renderCustomSelect`, `bindCustomSelect` |
| 3a | `media/name-rules.js` | Format rules for category and group names typed by the user: at most 40 characters, only letters (any language), numbers, spaces, and `- _ . & + # / ( ) :`, with at least one letter or number. Browser-only; loaded right after `utils.js`. | `NAME_MAX_LENGTH`, `normalizeName` (trim + collapse whitespace), `getNameFormatError` (first format problem or `""`) |
| 5 | `media/markdown-parser.js` | Lightweight Markdown → HTML converter. Supports: `##`/`###` headings, `**bold**`, `*italic*`, `` `inline code` ``, fenced code blocks, `- lists`, `1. lists`, `> blockquote`, and `\| tables \|`. No external dependencies. | `renderMarkdown`, `inlineMarkdown` |
| 6 | `media/modals/run-confirm.js` | Run Confirmation modal + Variable Input modal + Delete Confirm modal. | `renderToggleSwitch3`, `renderVariableToggleSwitch` (On/Off switch shared with the command form), `setVariableToggleSwitch`, `renderShellSelector`, `renderRunConfirmModal`, `renderVariableInputModal`, `renderDeleteConfirmModal` |
| 7 | `media/modals/command-form.js` | Single source of truth for the Command form UI, used by both **Add** and **Edit** modes. Rendered as a full tab. All field and variable-scope state lives in `commandFormBuffer`; global state is only written on submit. | `COMMAND_FORM_CTX`, `commandFormBuffer`, `getUserVariableNames`, `renderAutoVariablePicker` ("Insert variable" link + popover of auto variable chips in the Command Template label row; empty when `state.autoVariables` is empty), `renderCommandFormVariables`, `renderCommandForm`, `transferVariableData`, `pruneOrphanVariables`, `flushScopeDataToState`, `closeCommandForm`, `bindCommandFormVariableInputs`, `bindCommandFormScopeToggles`, `bindCommandFormEnumButtons`, `bindCommandFormTemplateInput`, `bindAutoVariablePicker` (opens/closes the popover, inserts the clicked chip token at the template caret and closes the popover; closes on outside click or Escape; its document handler is removed in `closeCommandForm`), `refreshCommandFormVariables` (repaints only `#command-form-variables-host` while typing in the template, so the textarea keeps its native Ctrl+Z history), `validateCommandForm`, `submitAddCommand`, `submitEditCommand`, `bindCommandFormEvents` |
| 8 | `media/modals/ai-settings.js` | AI Settings modal (provider selector + cascading model selector + API key) + localStorage model cache helpers + settings bind events | `renderAiSettingsModal`, `renderAiProviderSetupModal`, `bindAiSettingsEvents`, `getAiModelLabel`, `buildModelOptions`, `resolveSettingsModelId`, `getCachedModels`, `setModelsCache`, `clearModelsCache`, `getModelsCacheFetchedAt`, `formatTimeAgo` |
| 9 | `media/modals/ai-generate.js` | AI Generate prompt, loading overlay (planning network (canvas, randomly drifting nodes with travelling pulses) + orb, then a live group list with per-group status, command count and an overall counter, driven by `aiState.progress`; finished groups rise to the top and a short closing flash plays before the results view; Cancel button posts `aiCancelGenerate`), results modal (shows `aiState.warnings`), and generate/results bind events | `renderAiPromptModal`, `renderAiLoadingOverlay`, `getAiLoadingText`, `mergeAiProgress`, `updateAiLoadingView`, `startAiPlanNet`, `riseAiFinishedRows`, `playAiLoadingFinale`, `cancelAiLoadingFinale`, `applyAiGenerateResult`, `renderAiResultsModal`, `bindAiGenerateEvents` |
| 10 | `media/modals/ai-explain.js` | AI Explain modal — opens immediately in loading state when `.btn-explain` is clicked (the loading view reuses the planning network via `renderAiPlanVisual(false)` plus a Cancel button; closing while loading posts `aiCancelExplain`; results are matched by `requestId`); displays structured Markdown explanation of a CLI command returned by `explainWithAI`. Also hosts the language picker opened with Ctrl+click on `.btn-explain` (title "Select the explanation language", language cards six per row starting at `state.aiExplainLanguage`, a checkmark on the selected card, "Explain Command" and "Cancel" buttons; the choice is never remembered). Manages `aiExplainState` and `aiExplainLanguageState`. | `openAiExplainModal`, `closeAiExplainModal`, `openAiExplainLanguageModal`, `closeAiExplainLanguageModal`, `handleAiExplainResult` |
| 11 | `media/modals/enum-manager.js` | Enum Manager modal - manages enum variable options (title/value/description). Opened from the command form and writes through `commandFormBuffer.variableMeta` | `renderEnumManagerModal`, `bindEnumManagerEvents` |
| 12 | `media/modals/ai-check-status.js` | AI Check Status modal — shared by "Check Connection" and "Check Rate Limits" buttons in AI Settings. Injected directly into `document.body` (same pattern as `ai-explain.js`), independent of the main `render()` cycle. Shows a loading spinner, then either the connection result, the rate limit values (generic label/value rows built from whatever keys the provider returned), or — for providers with `hasApiRateLimits: false` — a message plus a clickable link to the provider's own rate-limit page. Manages `aiCheckStatusState`. | `openAiCheckConnectionModal`, `openAiCheckRateLimitsModal`, `closeAiCheckStatusModal`, `handleAiCheckConnectionResult`, `handleAiCheckRateLimitsResult` |
| 13 | `media/tabs/recent.js` | "Recent" tab — lists commands from both `state.data.commands` and `state.workspaceCommands.commands` that have `lastRunAt`, newest first | `renderRecentCommandsTab`, `bindRecentTabEvents` |
| 14 | `media/tabs/commands.js` | "Commands" tab (largest — filtering, table, sort, all action buttons + modals binding). Sort-mode drag auto-scrolls the table's `.table-scroll` area, not the page. | `renderCommandsTab`, `renderCommandsTable`, `bindCommandsTabEvents`, `bindCommandActionButtons`, `performCommandAction`, `dispatchCommandAction` |
| 15 | `media/tabs/favorites.js` | "Favorites" tab | `renderFavoritesTab`, `bindFavoritesTabEvents` |
| 16 | `media/tabs/variables.js` | "Variables" tab: lists every auto variable (`${@name}` token, current value, copy on click) and a format dropdown for each configurable one | `renderVariablesTab`, `renderAutoVarConfig`, `bindVariablesTabEvents` |
| 17 | `media/tabs/categories.js` | "Categories & Groups" tab (also hosts the AI Create entry point) | `renderCategoriesTab`, `renderCategoriesModal`, `bindCategoriesTabEvents`, `bindCategoriesModalEvents` (also used by the Commands tab quick-add-group button), `isManageModalNameDuplicate`, `getManageModalNameError` (format first via `getNameFormatError`, then duplicate), `updateManageModalNameHint`, `executeManageModalConfirm` |
| 17a | `media/tabs/search.js` | "Search" tab, opened from the header search button or Ctrl+F (Cmd+F on macOS). The tab appears in the tab bar after Commands with a close (X) button and starts empty; closing it returns to the tab it was opened from. Results come from all global commands plus the "Current Workspace" commands: every word of the query must appear in the Title, Description, Template or Cat/Group text (letter case ignored), ordered Title matches first, then Description/Template matches, then Cat/Group-only matches. A category dropdown (wrapperId `search-category-select`) narrows the results. Up/Down arrows and Enter / Shift+Enter in the box (or the previous/next buttons) move the highlighted result (`selected-command-row`) and the counter shows `i / N`. Escape clears the box, then closes the tab. Results refresh 120 ms after typing stops (and after an input-method word is finished), through a full `render()`; `render()` restores the box's focus and caret. Matched words are wrapped in `<mark class="search-hit">`: matches are found in the raw text and every piece is escaped on its own, so a match never lands inside an HTML entity or a variable's `<span>`. Each result shows Title with the Description below it, Template, Cat/Group and the same Actions as the Commands tab (without Go to command). Panels narrower than 800px stack each result in three rows (Title and Actions, Cat/Group, Template). The tab cannot be opened or closed while the Add/Edit form is open, and Ctrl+F is ignored while a modal is showing. | `parseSearchTerms`, `buildSearchEntries`, `searchCommandEntries`, `getSearchResults`, `getSearchHighlightRanges`, `markSearchHtml`, `markSearchTemplateHtml`, `getSearchActiveIndex`, `stepSearchIndex`, `getSearchCountLabel`, `isSearchShortcut`, `isSearchFormOpen`, `isSearchBlocked`, `ensureSearchDefaults`, `renderSearchTabButton`, `renderSearchTab`, `openSearchTab`, `closeSearchTab`, `bindSearchTabEvents`, `captureSearchInputFocus`, `restoreSearchInputFocus` |
| 18 | `media/render.js` | Master `render()` orchestrator + state hydration + event binding entry points. `render()` wraps the `#app` rebuild in `captureTableScroll()` / `restoreTableScroll()`. In the Recent, Favorites, and Commands tabs the page does not scroll: the tab card stretches to the panel bottom and only the table rows scroll inside `.table-scroll` under a sticky header. The Categories & Groups tab follows the same rule: `.manage-card` fills the panel bottom, `.manage-layout` fills the card, and only each `.manage-list` scrolls. The header holds the search button (`btn-open-search`, disabled while the Add/Edit form is open) before the gear menu; the Search tab entry comes from `renderSearchTabButton()`, and `render()` captures and restores the focus of `#search-input` around the `#app` rebuild. `renderWorkspaceLabel()` renders the workspace label bar below the header: a plain text label in single-root mode; a `renderCustomSelect` dropdown (wrapperId `workspace-folder-select`) in multi-root mode, bound in `bindTopActions()` to post `setActiveWorkspaceFolder`. | `render`, `hydrateState`, `ensureSelectionDefaults`, `renderWorkspaceLabel`, `bindEvents`, `bindTopActions`, `bindHeaderMenu`, `bindTabs`, `bindModalDismiss`, `bindRowSelectionEvents` |
| 19 | `media/messages.js` | Single `window.addEventListener("message", ...)` block — all extension messages are handled inline with `if (message.type === ...)` branches. No named handler functions are exported. | _(none — all logic is inline inside the listener)_ |
| 20 | `media/main.js` | Loaded last. Contains: a `contextmenu` event listener (suppresses context menu unless text is selected), the tooltip IIFE (VS Code-style hover tooltips via event delegation), an IIFE that reports variable-field focus changes to the extension (`reportVariableFieldFocus`), and a single `vscode.postMessage({ type: "ready" })` call to signal the extension. No named post functions — all `postMessage` calls are inlined at their call sites throughout tabs and modals. | _(none)_ |

---

## Variable Scope System

Variables support three storage scopes. The `[Local | Off | Global]` toggle on each variable row controls the **active preference** — not where the value is exclusively saved. Each scope stores its value independently.

| Scope | Storage | Behavior |
| - | - | - |
| **Local** | `.vscode/runbox.data.json` (workspace) | Value saved per-workspace; shown when that workspace is open |
| **Global** | `~/.runbox/data.json` | Value shared across all workspaces |
| **Off** | In-memory only (never written to disk) | Value available for current session only; cleared on extension reload |

### Key Design Rules

- Saving Local does **not** delete Global, and vice versa.
- The toggle is a **preference** (which scope to display/use), not an exclusive assignment.
- `getCommandDraft(commandId)` returns the **resolved value** based on the current preference (read-only computed).
- To read/write scope values directly, use the scope-specific draft getters.

### Scope Draft Functions (in `media/utils.js`)

| Function | Description |
| - | - |
| `getCommandLocalDraft(commandId)` | Returns mutable `{ [varName]: value }` for the workspace-local scope |
| `getCommandGlobalDraft(commandId)` | Returns mutable `{ [varName]: value }` for the global scope |
| `getCommandSessionDraft(commandId)` | Returns mutable `{ [varName]: value }` for the session-only scope (Off) |
| `getCommandDraft(commandId)` | **Read-only computed** — resolved value per variable based on `commandRemember` |
| `getCommandRemember(commandId)` | Returns `{ [varName]: "local" \| "global" \| "off" }` — the scope preference map |
| `buildCommandVariablesPayload(commandId)` | Returns `{ commandId, local, global }` — the non-empty Local/Global values of that one command (session excluded). An empty map deletes the command's entry in that scope. |
| `persistCommandVariables(commandId)` | Sends `buildCommandVariablesPayload(commandId)` as `saveCommandVariables` and counts it in `uiState.pendingVariableSaves` until `saveVariablesResult` confirms it |
| `updateScopeIndicatorDots(container, ...)` | Toggles `.has-value` class on scope buttons to show/hide blue indicator dot |

### `uiState` Scope-Related Fields

```js
uiState = {
  // Primary scope stores — each scope is independent
  commandLocalDrafts: {}, // { [commandId]: { [varName]: value } }
  commandGlobalDrafts: {}, // { [commandId]: { [varName]: value } }
  commandSessionDrafts: {}, // { [commandId]: { [varName]: value } } — never persisted

  // Scope preference per variable
  commandRemember: {}, // { [commandId]: { [varName]: "local"|"global"|"off" } }

  // Variable saves sent but not yet confirmed
  pendingVariableSaves: {}, // { [commandId]: number }
};
```

`commandLocalDrafts`/`commandGlobalDrafts` mirror disk: `hydrateState()` (`media/render.js`) rebuilds them from `state.commandVariables`/`state.globalCommandVariables` on every `state` message, including those triggered by another VS Code window's saves, and clears entries no longer on disk. A command listed in `pendingVariableSaves` is skipped, so a `state` message read before its save landed cannot revert it. Open editors keep their input: the command form and the variable input modal edit their own buffers.

### `variableInputState` Buffer Fields

The variable input modal uses **in-memory buffers** so that Cancel never writes to disk:

```js
variableInputState = {
  localScopeBuffer: {}, // Temp buffer for "local" scope edits — written to scope draft only on Confirm
  globalScopeBuffer: {}, // Temp buffer for "global" scope edits
  sessionScopeBuffer: {}, // Temp buffer for "off" scope edits
};
```

### `commandFormBuffer` Scope Fields

The command form (Add and Edit) never mutates `uiState` while it is open. It works on
an isolated buffer declared in `media/modals/command-form.js`:

```js
commandFormBuffer = {
  mode: null, // "add" | "edit" | null
  commandId: null, // null in "add" mode
  local: {}, // { [varName]: value }
  global: {}, // { [varName]: value }
  session: {}, // { [varName]: value }
  remember: {}, // { [varName]: "local"|"global"|"off" }
  variableMeta: "{}", // JSON string, also written by the Enum Manager
  _typeStash: {}, // values set aside by setVarType(), restored on switching back before saving
};
```

`getVarType(name)` returns `"text"`, `"toggle"` or `"enum"` from `variableMeta`.
`setVarType(name, type)` is called by the Type dropdown of each variable row.
`getToggleState(name)` / `setToggleState(name, isOn)` read and write a Toggle's On/Off state in the variable's active scope.

`captureNew(category, presetGroupId)` and `capture(command)` fill the buffer,
`hasChanged()` compares it against the captured original, and `clear()` resets it.
`flushScopeDataToState(commandId)` copies `local` / `global` / `session` / `remember`
into `uiState` on submit. Cancelling simply calls `clear()`, so no snapshot or
restore step is needed.

### Variable Types (Text / Toggle / Enum)

Each variable row of the command form has a Type dropdown (`var-type-wrap-{varName}`). An Enum shows the **Set Enum** button next to it and a Toggle shows its On/Off switch (`.variable-form-toggle`); Text shows nothing, and its dropdown fills the column.

| Type | `variableMeta[name]` | What the scopes hold |
| - | - | - |
| **Text** | no entry | The typed value |
| **Enum** | `{ type: "enum", enumValues }` | The picked or typed value. An Enum with no values is saved as Text |
| **Toggle** | `{ type: "toggle", value }` | The On/Off state: `RUNBOX_TOGGLE_ON` for On, no value for Off |

- A Toggle's value is part of the command, so it is the same in every scope and workspace. It is required: the form refuses to save an empty value, spaces only, or the empty value marker.
- The Toggle state uses the scopes like any value, so Off (session-only) is allowed. With no stored state a Toggle is Off.
- The form switch edits the state of the active scope in the buffer, and switching the scope shows that scope's state, the way a text input shows that scope's value. Save applies it; Cancel discards it.
- `resolveCommandTemplate` and `highlightResolvedHtml` (through `getVariableSubstitution`) insert the value while On and remove the token while Off, with the same space handling as an empty value.
- `getMissingVariables` never lists a Toggle, so a Toggle alone does not open the variable input modal. The switch is changed from **Edit Variables** in the Run Confirm modal, or by holding the modifier key while clicking **Insert**.
- Switching between Text/Enum and Toggle moves the variable's scope values to `_typeStash` and restores the ones kept for the other kind. A new Toggle takes its value from the active scope's text value.

### Scope Indicator Dot (`.scope-value-dot`)

Each `[Local | Off | Global]` toggle button contains a `<span class="scope-value-dot">` that is **always visible**:

- Default state (dim): that scope has no stored value
- `.has-value` class (bright blue): that scope has a stored value

---

## Target Shell System

Commands can be tagged with the shell environment they were written for, so that
running them auto-selects a matching terminal profile instead of relying on the
user's default shell.

### Data Model

Each command may carry an optional `targetShell` field, a string identifier from
the fixed set: `"pwsh"`, `"powershell"`, `"cmd"`, `"bash"`, `"wsl"`, `"zsh"`,
`"sh"`. `"pwsh"` (PowerShell 7+, `pwsh.exe`) and `"powershell"` (Windows
PowerShell 5.1, `powershell.exe`) are distinct values — they are different,
independently installed programs with real syntax/feature differences, not
just a version number. The field is validated in `lib/normalize.js` against
`VALID_TARGET_SHELLS` (a `Set` that must stay in sync with the classification
logic in `detectShellType`). An invalid or empty value is dropped, and the key
is omitted from the stored command object entirely — matching the same
"omit-if-empty" convention used for `helpUrl` and `variableMeta`.

### Where `targetShell` Is Set

- **Manually** - via the "Target Shell" dropdown in the shared command form
  (`media/modals/command-form.js`, wrapper `command-form-shell-wrap`), used by
  both Add and Edit modes. It uses the shared `TARGET_SHELL_OPTIONS` list
  defined in `media/state.js`.
- **By AI generation** — the AI Generate modal lets the user pick a target
  shell for the prompt (`ai-shell-select-wrap` in
  `media/modals/ai-generate.js`). `lib/ai/systemInstruction.js`
  (`buildShellContext()`) appends that shell name to every generation
  instruction so the AI writes shell-appropriate syntax, and
  `lib/ai/generation.js` tags each generated command with the matching
  `targetShell`.

### Matching a Command to a Real Terminal Profile

1. `lib/terminal.js` → `detectShellType(shellPath)` classifies a shell
   executable path (e.g. `pwsh.exe`, `bash.exe`) into the same standardized
   identifier set used by `targetShell`.
2. `getTerminalProfiles()` calls `detectShellType()` for every configured VS
   Code terminal profile and attaches the result as `shellType` on each
   profile entry sent to the webview (`state.terminalProfiles.profiles`).
3. `findMatchingShellProfile(targetShell)` in `media/utils.js` collects every
   profile in `state.terminalProfiles.profiles` whose `shellType` equals the
   requested `targetShell`, or returns `null` if none matches or `targetShell`
   is empty. When more than one profile matches (e.g. a "PowerShell" profile
   and a "Windows PowerShell" profile that both resolve to the same classic
   `powershell.exe`, a setup VS Code's own "Select Default Profile" flow
   produces when PowerShell 7+ is not installed), the profile named after VS
   Code's own naming convention for that shell type is preferred
   (`PREFERRED_PROFILE_NAME_BY_SHELL_TYPE`: `"powershell"` → "Windows
   PowerShell", `"pwsh"` → "PowerShell"); otherwise the first match is
   returned.

### Target Shell Transparency Indicator (Command Form)

Since a terminal profile's display name never guarantees which real
executable it points to, `describeShellSelection(targetShell)` in
`media/utils.js` reuses `findMatchingShellProfile()` to describe the outcome
directly instead of leaving the user to guess. It returns `null` for "Any
Shell" (empty `targetShell`), or `{ status: "matched"|"unmatched", profile,
duplicates }` — `duplicates` lists every other configured profile that
resolves to the same `shellType`, if any.

`renderTargetShellCheck(targetShell)` in `media/modals/command-form.js` calls
this on every render of the Command form (both Add and Edit modes, always
reflecting the current `commandFormBuffer.targetShell` — not only right after
a change) and renders a short indicator below the "Target Shell" field:

- **Matched** → `✓ Matches: <profile name>`, with a tooltip showing the full
  resolved executable path and, when `duplicates` is non-empty, which other
  profile names resolve to the exact same executable.
- **Unmatched** → `⚠ No matching profile`, with a tooltip stating no
  configured profile resolves to this shell type on this machine.
- **Any Shell** → nothing is rendered.

The same `describeShellSelection()` result also drives
`buildTargetShellOptions()` (`media/modals/command-form.js`), which dims every
option in the "Target Shell" dropdown itself (`itemClass:
"cs-item-shell-unmatched"`, see `media/styles.css`) whose shell type has no
matching profile — so the lack of a match is visible directly in the closed
list, before the user even selects it. This is purely visual: every option
remains fully selectable, since Target Shell is a suggestion, never a
restriction. "Any Shell" is never dimmed.

### Run Confirm Auto-Selection

When the Run Confirm modal is opened for a command (Run button click, or
after resolving missing variables), `media/tabs/commands.js` calls
`resolveRunShell(command)` (`media/utils.js`), which depends only on that
command and the configured profiles:

- **Match found** → the profile matching `command.targetShell` pre-selects
  the shell dropdown in the Run Confirm modal (`renderShellSelector()` in
  `media/modals/run-confirm.js`).
- **No match** (empty `targetShell` / "Any Shell", or no configured profile
  has that `shellType`) → VS Code's default terminal profile
  (`state.terminalProfiles.defaultProfile`), then the first configured
  profile; `null` when no profile exists (the extension side then uses the
  VS Code default terminal).

`runConfirmState.selectedShell*` is scoped to a single Run Confirm session:
it is reset to `null` on Run, Cancel, outside-click dismissal, and command
deletion, so a shell picked manually for one run never carries over to
another command. Returning from the "Edit Variables" modal into the same
Run Confirm session keeps the manually picked shell.

The user can still override the auto-selected shell manually via the
dropdown before confirming; the override applies to that run only.

---

## Message Flow — Webview ↔ Extension

### Webview → Extension (`vscode.postMessage`)

All `vscode.postMessage` calls are inlined at their call sites in tabs, modals, and `media/render.js`. There are no named sender functions.

| `message.type` | Call site | Handler (in `lib/handlers.js`) |
| - | - | - |
| `ping` | `media/connection-watchdog.js` (heartbeat interval) | first branch of the dispatch table in `extension.js` — replies with `pong` immediately, independent of any business state or file I/O |
| `ready` | `media/main.js` (startup) | `postState(panel)` in `extension.js` |
| `requestState` | `media/messages.js` (on `aiSaveSettingsResult`) | `postState(panel)` in `extension.js` |
| `saveData` | `media/utils.js` (`persistDataThenRender`) | `handleSaveCommandsData` |
| `saveWorkspaceCommandsData` | `media/utils.js` (`persistWorkspaceCommandsThenRender`) | `handleSaveWorkspaceCommandsData` |
| `applyOperation` | `media/utils.js` (`persistWorkspaceOperation`/`persistGlobalOperation`) | `handleApplyOperation` |
| `clearRecent` | `media/tabs/commands.js` (`executeDeleteConfirm`, Clear Recent confirmation) | `handleClearRecent` |
| `saveCommandMove` | `media/utils.js` (`persistCommandMoveThenRender`) | `handleSaveCommandMove` |
| `saveCommandVariables` | `media/utils.js` (`persistCommandVariables`) | `handleSaveCommandVariables` |
| `performAction` | `media/tabs/commands.js` (`performCommandAction`) | `handlePerformAction` |
| `openCommandsFile` | `media/render.js` (`bindTopActions`) | `openGlobalCommandsFile` |
| `openGlobalDataFile` | `media/render.js` (`bindTopActions`) | `openGlobalDataFile` |
| `openLocalDataFile` | `media/render.js` (`bindTopActions`) | `openLocalDataFile` |
| `openExternalUrl` | `media/utils.js` (`bindCmdTitleLinks`), various | `handleOpenExternalUrl` |
| `pickFile` | `media/utils.js` (`applyVariableShortcut("pickFile")`, triggered by `Ctrl/Cmd+Shift+O` on a focused Enter Variable Values text input) | `handlePickFile` |
| `variableFieldFocus` | `media/utils.js` (`reportVariableFieldFocus`, bound to `focusin`/`focusout`/window `blur`/`focus` in `media/main.js` and called at the end of `render()`; payload `{ focused, filePickable }`, posted only when the state changes) | dispatch table in `extension.js` — calls `setVariableFieldContext` (`setContext` for `runBox.variableFieldFocused` / `runBox.variableFilePickable`); ignored unless the sender is the tracked `panel` |
| `aiGetSettings` | `media/modals/ai-settings.js` (`bindAiSettingsEvents`) | `handleAiGetSettings` |
| `aiSaveSettings` | `media/modals/ai-settings.js` (`bindAiSettingsEvents`) | `handleAiSaveSettings` |
| `aiGenerate` | `media/modals/ai-generate.js` (`bindAiGenerateEvents`) | `handleAiGenerate` |
| `aiCancelGenerate` | `media/modals/ai-generate.js` (`btn-ai-loading-cancel`) | `handleAiCancelGenerate` |
| `aiInsert` | `media/modals/ai-generate.js` (`bindAiGenerateEvents`) | `handleAiInsert` |
| `saveAutoVariablesSettings` | `media/tabs/variables.js` | `handleSaveAutoVariablesSettings` |
| `requestAutoVariables` | `media/utils.js` (`requestRunConfirmAutoValues`, called when the Run Confirm modal opens); payload `{ requestId }` | `handleRequestAutoVariables` (dispatch table injects `workspaceFolder`) |
| `saveFavorites` | `media/utils.js` (`persistFavorites(commandId, { global?, local? })`), called from `media/tabs/commands.js`, `media/tabs/favorites.js`, `media/modals/command-form.js`. Payload carries one command's change only, never a whole list. | `handleSaveFavorites` |
| `aiListModels` | `media/modals/ai-settings.js`, `media/messages.js` | `handleAiListModels` |
| `aiRefreshAllModels` | `media/modals/ai-settings.js` (`bindAiSettingsEvents`) | `handleAiRefreshAllModels` |
| `setActiveWorkspaceFolder` | `media/render.js` (`bindTopActions`) | dispatch table in `extension.js` — persists `fsPath` in `context.workspaceState` and calls `postState()` |
| `saveUiPreference` | `media/utils.js` (`saveUiPreference`) | dispatch table in `extension.js`, persists one key of `uiPreferences` in `context.workspaceState`, does not call `postState()` |
| `aiExplain` | `media/modals/ai-explain.js` (`openAiExplainModal`; payload `{ command, requestId, language? }`; `language` is set only when chosen in the Ctrl+click language picker) | `handleAiExplain` |
| `aiCancelExplain` | `media/modals/ai-explain.js` (`closeAiExplainModal` while loading, including the Cancel button) | `handleAiCancelExplain` |
| `aiCheckConnection` | `media/modals/ai-check-status.js` (`openAiCheckConnectionModal`) | `handleAiCheckConnection` |
| `aiCheckRateLimits` | `media/modals/ai-check-status.js` (`openAiCheckRateLimitsModal`) | `handleAiCheckRateLimits` |

**`saveCommandVariables` payload format:** `{ commandId, local: { [varName]: value }, global: { [varName]: value } }` — one command's values in both scopes; each replaces only that command's entry in its own data file (an empty map deletes it).

**`performAction` payload format (multi-root addition):** includes `activeFsPath?: string` — the workspace folder path selected in the run-confirm modal. Used by `handlePerformAction` to resolve `${@workspaceFolder}`/`${@workspaceName}` and open the terminal with `cwd`. Absent for Use and Copy, where the extension falls back to the injected `panelFsPath`. `resolvedCommand` carries user variables already substituted; `${@name}` tokens are either still present (resolved by the extension at execution time) or, for Run Confirm, already substituted with the values the modal displayed.

### Extension → Webview (`panel.webview.postMessage`)

| `message.type` | Handled by (in `media/messages.js`) | Effect |
| - | - | - |
| `pong` | inline `window.addEventListener("message", ...)` in `media/connection-watchdog.js` (not `media/messages.js`) | Clears the pong-wait timer; if `connectionLost` was `true`, resets it to `false` and calls `render()` so the "Service connection lost" modal disappears |
| `state` | `handleState` | Updates `state` + calls `render()`. Payload includes `aiOutputLanguages` (the supported AI language list) and `aiExplainLanguage` (the `runBox.aiExplainLanguage` setting; re-posted when that setting changes), `workspaceFolder` (the resolved active folder) and `workspaceFolders: Array<{ name, fsPath }>` (all open folders — empty array in single-root or no-workspace mode). |
| `saveResult` | `handleSaveResult` | Shows success/error notice |
| `saveWorkspaceCommandsDataResult` | inline in message dispatcher | Shows success/error notice for a full "Current Workspace" section overwrite; on failure, requests a fresh `state` to roll back the optimistic render |
| `applyOperationResult` | inline in message dispatcher | On success: shows success notice (authoritative state already refreshed by the extension's own `postState()` call before this message). On `conflict: true`: calls `handleEditConflict(currentCommand)` to open the edit-edit conflict modal instead of a generic failure notice. On any other failure: shows error notice and requests a fresh `state` to roll back the optimistic render. |
| `saveVariablesResult` | inline in message dispatcher | Clears the command's `uiState.pendingVariableSaves` entry (`payload.commandId`); on success updates `state.commandVariables`/`state.globalCommandVariables` (no re-render, to keep input focus) |
| `actionResult` | `handleActionResult` | Shows notice for copy/run/use |
| `aiSettingsResult` | `handleAiSettingsResult` | Populates `aiState` + re-renders |
| `aiSaveSettingsResult` | `handleAiSaveSettingsResult` | Shows save confirmation |
| `aiGenerateProgress` | inline in message dispatcher | Full mode only. Payload `{ stage: "outline" }`, `{ stage: "groups", groups: [{ name, commands }] }`, or `{ stage: "details", done, total, index, status }`. `mergeAiProgress()` folds it into `aiState.progress` (a per-group list with `queued`/`active`/`done`/`failed` status) and `updateAiLoadingView()` patches the loading overlay in place (no `render()`). Ignored unless `aiState.view === "loading"`. |
| `aiGenerateResult` | inline in message dispatcher | Ignored unless `aiState.view === "loading"` (the user may have cancelled). On success the loading overlay plays a short closing flash (`playAiLoadingFinale`) and then `applyAiGenerateResult()` applies the payload; `payload.result` is `{ mode: "full", category, commands, warnings }` or `{ mode: "single", command }`; sets `aiState.result` (`{ category, commands }` or the command), `aiState.warnings`, and all `checkedIds`, then shows the results view. On failure, shows `payload.message` in the prompt view. |
| `aiInsertResult` | `handleAiInsertResult` | Shows insert confirmation notice |
| `saveFavoritesResult` | `handleSaveFavoritesResult` | Shows favorites save result |
| `saveAutoVariablesSettingsResult` | `handleSaveAutoVariablesSettingsResult` | Shows auto-vars save result |
| `autoVariablesResult` | inline in message dispatcher | Ignored unless the Run Confirm modal is open and `payload.requestId` matches `runConfirmState.autoRequestId`; stores the values in `runConfirmState.autoValues` and re-renders (preview updates, Run is enabled) |
| `aiListModelsResult` | inline in message dispatcher | On success: saves fetched models to localStorage cache and applies them to `aiState.aiProviderSetup[provider].models`. On failure or empty result: caches the static models from config to prevent re-fetching on next open. Re-renders only if result is for the currently displayed provider. |
| `aiDeleteKeyResult` | inline in message dispatcher | On success: clears the model cache for the provider and re-fetches settings via `aiGetSettings`. Shows a confirmation notice. |
| `aiExplainResult` | `handleAiExplainResult` (in `media/modals/ai-explain.js`) | Ignored unless `payload.requestId` matches `aiExplainState.requestId` and the modal is visible. Sets `aiExplainState.loading = false`; populates `markdown` or `error`; repaints the explain modal content without calling `render()` |
| `variableShortcut` | inline in message dispatcher | Calls `applyVariableShortcut(payload.action)` (`"pickFile"` or `"toggleEmpty"`), which acts on the variable field that currently has focus and does nothing when none has focus. Sent by the `runBox.variable.pickFile` and `runBox.variable.toggleEmpty` commands. |
| `pickFileResult` | inline in message dispatcher | On success: writes the selected `fsPath` into the matching `.variable-modal-input[data-variable-name]` and updates `variableInputState.inputValues`. No `render()` call, to avoid focus loss while editing. |

---

## Custom Dropdown IDs Reference

All dropdowns use `renderCustomSelect()` + `bindCustomSelect()` from `media/utils.js`.

| Location | `wrapperId` | File |
| - | - | - |
| Commands Tab — category | `custom-category-select` | `media/tabs/commands.js` |
| Commands Tab — column toggle | `col-toggle-wrap` | `media/tabs/commands.js` — menu of checkboxes in two sections: table columns (`data-col-group="column"`) and row action buttons (`data-col-group="action"`) |
| Search Tab — category filter | `search-category-select` | `media/tabs/search.js` — "All categories" first, then "Current Workspace" (only when a workspace folder is open) and every category |
| Run Confirm Modal — shell | `shell-selector-wrap` | `media/modals/run-confirm.js` |
| Command Form (Add + Edit) - category | `command-form-category-wrap` | `media/modals/command-form.js` |
| AI Settings Modal — provider | `ai-provider-select-wrap` | `media/modals/ai-settings.js` |
| AI Settings Modal — model | `ai-model-select-wrap` | `media/modals/ai-settings.js` |
| AI Generate Modal — target shell | `ai-shell-select-wrap` | `media/modals/ai-generate.js` |
| Command Form (Add + Edit) - target shell | `command-form-shell-wrap` | `media/modals/command-form.js` |
| Variable inputs - enum type | `enum-var-wrap-{varName}` | `media/modals/run-confirm.js` (variable input modal), `media/modals/command-form.js` |
| Command Form (Add + Edit) - variable type (Text / Toggle / Enum) | `var-type-wrap-{varName}` | `media/modals/command-form.js` |
| Variables Tab — auto variable format (one per configurable variable: `date`, `time`) | `auto-var-{name}-format-wrap` | `media/tabs/variables.js` |
| **Header** — workspace folder (multi-root only) | `workspace-folder-select` | `media/render.js` — visible only when `state.workspaceFolders.length > 1`; selecting a folder posts `setActiveWorkspaceFolder` to the extension |

### `renderCustomSelect()` — Option Item Schema

Each element in the `options` array passed to `renderCustomSelect()` supports the following keys:

| Key | Type | Required | Description |
| :-: | :-: | :-: | - |
| `value` | string | ✅ | The value stored and passed to `onChange` |
| `label` | string | ✅ | The display text shown in the button and menu |
| `tooltip` | string | optional | Added as `data-tooltip` on the `.cs-item` element |
| `badge` | string | optional | Raw HTML string (e.g. an SVG icon) injected inside `.cs-item-badge` next to the label |
| `badgePosition` | string | optional | `"start"` = badge appears before the label; omit or `"end"` = badge appears after the label |

The label and badge are always wrapped together inside `<span class="cs-item-label-group">`, keeping them visually grouped and separated from the checkmark which sits at the far right.

**Current usage of `badge`:** The AI Provider dropdown (`ai-provider-select-wrap`) renders a key icon (`icons.key`) for every provider. The icon uses `.key-active` (green) when the provider has a saved API key, and `.key-inactive` (muted) when it does not. `badgePosition` is set to `"start"` so the icon appears to the left of the provider name.

### Dropdown Opening Direction

The `menuUp` argument of `renderCustomSelect()` (forwarded to the `cs-menu` class) controls the opening direction:

- `menuUp: true` — the menu always opens upward (`cs-menu-up`). It is never auto-flipped.
- `false` / omitted — the menu opens downward by default. `bindCustomSelect()` measures the rendered menu height (already capped by `.cs-menu-items-wrapper { max-height: 300px }`) against the space below the button at open time; when that space is insufficient, the menu flips upward via `cs-menu-up`. If neither side fits, it uses the side with more space.

Direction is computed on every open, so it re-evaluates as the page scrolls or the panel resizes.

A dropdown inside the variable input dialog (`#variable-input-overlay`), whose box scrolls and would clip an absolutely positioned menu, is drawn relative to the window instead. `computeFixedMenuPosition()` (`media/utils.js`, a pure function covered by `testing/custom-select.test.js`) places it below the button, above it when the space below is too small and the space above is larger, and always inside the window. The menu closes when the page scrolls or the window resizes.

---

## Tooltip System

The tooltip system is a self-contained IIFE in `media/main.js`. It uses event delegation on `mouseover`/`mouseout` to show a VS Code-style floating tooltip after a 550 ms delay. A single DOM element (`.tr-tooltip-hover`) is created once and reused for every tooltip.

### Data Attributes

| Attribute | Type | Required | Description |
| - | - | :-: | - |
| `data-tooltip` | string | no | Body text. Bold. Supports HTML. |
| `data-tooltip-header` | string | no | Header text. Smaller, muted. Appears above the body. Supports HTML. |
| `data-tooltip-footer` | string | no | Footer text. Smaller, muted. Appears below a divider line. Supports HTML. |
| `data-tooltip-pos` | string | no | Position: `top`, `bottom` (default), `left`, `right`. |

Any combination is valid. Sections that have no value are not rendered. A divider line (`.tr-tooltip-divider`) is inserted automatically between the body/header area and the footer when both are present.

### CSS Classes

| Class | Element | Description |
| - | :-: | - |
| `.tr-tooltip-hover` | root container | Fixed-position wrapper, handles shadow and arrow |
| `.tr-tooltip-header` | header section | Small, 75% opacity |
| `.tr-tooltip-body` | body section | Bold text |
| `.tr-tooltip-divider` | divider | 1px border, 50% opacity |
| `.tr-tooltip-footer` | footer section | Small, 65% opacity |

### Usage Examples

```html
<!-- Body only (backward-compatible with all existing usages) -->
<button data-tooltip="Run command">...</button>

<!-- Body + Footer -->
<button data-tooltip="git status" data-tooltip-footer="Shows the working tree status">...</button>

<!-- Header + Body + Footer -->
<button data-tooltip-header="Title" data-tooltip="Value" data-tooltip-footer="Description">...</button>

<!-- Position override -->
<button data-tooltip="Remove from favorites" data-tooltip-pos="left">...</button>
```

> **Note:** `data-tooltip` values are injected via `innerHTML`. Use only with trusted code — never with user input.

---

## Styling

- **All styles** live in `media/styles.css` — single stylesheet, never inline.
- **Dynamic values only:** `el.style.setProperty("--custom-prop", value)` is allowed for runtime-computed values (e.g., textarea heights).
- VS Code CSS variables (e.g., `--vscode-button-background`) are used throughout for theme compatibility.

---

## Button Reference

### Part 1 — Unique ID Buttons

Buttons with a unique `id` attribute. Located via `document.getElementById(id)`.

#### Header Actions — `media/render.js`

| Button ID | Purpose |
| - | - |
| `btn-open-search` | Magnifier button before the gear: opens the Search tab (`openSearchTab()`); the tooltip shows the Ctrl+F / Cmd+F shortcut. Disabled while the Add/Edit form is open |
| `btn-header-menu` | Gear button at the far right of the header; opens the header menu (`#header-menu`, anchored to the button's right edge so it grows to the left). Bound in `bindHeaderMenu()`: closes on outside click, item click, Escape (focus returns to the button), or Tab; ArrowUp/ArrowDown/Home/End move between enabled items |
| `btn-open-local-data-file` | Header menu item: open workspace-local unified data JSON file in VS Code editor (disabled when no workspace is open) |
| `btn-open-global-data-file` | Header menu item: open global unified data JSON file in VS Code editor |
| `btn-open-commands-file` | Header menu item: open global `commands.json` file in VS Code editor |
| `btn-ai-settings` | Header menu item: open the AI Settings modal |

#### Search Tab — `media/tabs/search.js`

| Button ID | Purpose |
| - | - |
| `btn-close-search` | X button in the tab bar entry (bound in `bindTabs()`): closes the Search tab and returns to the tab it was opened from. Disabled while the Add/Edit form is open |
| `btn-search-prev` | Highlight the previous result (wraps from the first to the last); disabled when there are no results |
| `btn-search-next` | Highlight the next result (wraps from the last to the first); disabled when there are no results |

#### Commands Tab — `media/tabs/commands.js`

| Button ID | Purpose |
| - | - |
| `btn-toggle-sort` | Toggle drag-to-reorder sort mode on/off |
| `btn-add-with-ai` | Open the AI Generate modal scoped to the selected group |

#### Recent Tab — `media/tabs/recent.js`

| Button ID | Purpose |
| - | - |
| `btn-clear-recent` | Clear all recent command history |

#### Favorites Tab — `media/tabs/favorites.js`

| Button ID | Purpose |
| - | - |
| `btn-restore-unfav-confirm` | Re-enable the removal confirmation dialog (shown when skip-confirm is active) |
| `btn-fav-unfavorite-all` | Remove command from all favorites scopes immediately |
| `btn-fav-save` | Confirm and save the selected favorite tag |
| `btn-fav-cancel` | Cancel the favorite tag selection |
| `btn-unfav-confirm-remove` | Confirm removal from favorites |
| `btn-unfav-confirm-cancel` | Cancel the unfavorite confirmation |

#### Categories Tab — `media/tabs/categories.js`

| Button ID | Purpose |
| - | - |
| `btn-create-with-ai` | Open the AI Generate modal from the categories panel |
| `btn-open-add-category-modal` | Open the inline modal to add a new category |
| `btn-open-add-group-modal` | Open the inline modal to add a new group (disabled if no category selected) |
| `btn-manage-modal-confirm` | Confirm the add/rename category or group action (disabled while the name has a format problem or is a case-insensitive duplicate; the red `#manage-modal-error` hint sits at the far left of the button row) |
| `btn-manage-modal-cancel` | Cancel the add/rename modal |

#### Commands Tab — Quick Add Group — `media/tabs/commands.js`

| Button ID | Purpose |
| - | - |
| `btn-quick-add-group` | Icon-only "+" button (class `group-add-tag`) after the last group in the Groups row. Opens the same add-group modal as `btn-open-add-group-modal`; the new group becomes the active Commands group filter. Disabled together with the groups row in sort mode. Not a group filter. |

#### Enum Variable Manager — `media/modals/enum-manager.js`

| Button ID | Purpose |
| - | - |
| `btn-enum-add-confirm` | Add or update an enum option value |
| `btn-enum-edit-cancel` | Cancel editing an existing enum option |
| `btn-enum-manager-close` | Close the enum manager (every change is applied live) |

#### Run Confirm Modal — `media/modals/run-confirm.js`

| Button ID | Purpose |
| - | - |
| `btn-confirm-run-variables` | Open the variable input modal before running (shown only when command has variables) |
| `btn-confirm-run-yes` | Confirm and run the command in the terminal |
| `btn-confirm-run-no` | Cancel the run confirmation |
| `btn-variable-input-confirm` | Confirm variable values and proceed |
| `btn-variable-input-cancel` | Cancel variable input and discard buffer |
| `.variable-modal-toggle` | On/Off switch of a Toggle variable (`role="switch"`, `aria-checked`, `data-variable-name`); Confirm stores On as `RUNBOX_TOGGLE_ON` in the active scope |
| `btn-confirm-delete-yes` | Confirm command deletion |
| `btn-confirm-delete-no` | Cancel command deletion |

#### AI Generate Modal — `media/modals/ai-generate.js`

| Button ID | Purpose |
| - | - |
| `ai-model-label-link` | Displays the active provider and model name; clicking opens AI Settings and returns to the prompt modal after closing |
| `btn-ai-generate` | Send the prompt to the AI provider and generate commands |
| `btn-ai-prompt-cancel` | Close the AI prompt input without generating |
| `btn-ai-loading-cancel` | Cancel the running generation (posts `aiCancelGenerate`) and return to the prompt |
| `btn-ai-insert` | Insert selected AI-generated commands into the data (disabled when nothing selected) |
| `btn-ai-results-cancel` | Close the AI results view without inserting |

#### AI Settings Modal — `media/modals/ai-settings.js`

| Button ID | Purpose |
| - | - |
| `btn-ai-get-api-key` | Open the AI provider's API key page in the browser |
| `btn-ai-show-setup-help` | Open the step-by-step setup help view |
| `btn-ai-settings-save-api-key` | Save the API key only without closing the modal; clears the model cache for the provider then triggers a model list refresh so the user can pick a model before clicking Save |
| `btn-ai-settings-save` | Save the API key to VS Code `SecretStorage` and persist the selected model ID to VS Code settings (`runBox.aiModel`); also clears model cache if a new key was entered |
| `btn-ai-settings-cancel` | Close the AI settings modal |
| `btn-ai-setup-open-url` | Open the provider URL from inside the setup help view |
| `btn-ai-setup-close` | Close the setup help view |
| `btn-ai-refresh-models` | Fetch the latest model list for all providers that have a saved API key (bound in `bindAiSettingsEvents` in `media/modals/ai-settings.js`) |
| `btn-ai-delete-api-key` | Remove the saved API key for the currently selected provider (shown only when a key is already saved) |
| `btn-ai-check-connection` | Verify API key validity and connectivity for the selected provider; opens the AI Check Status modal (loading → result) |
| `btn-ai-check-rate-limits` | Check current rate limit usage for the selected provider; opens the AI Check Status modal. If the provider does not support proactive rate limit checks (`hasApiRateLimits: false`), shows a message and a link to the provider's rate-limit page instead |
| `btn-ai-check-status-close` | Close the AI Check Status modal (in `media/modals/ai-check-status.js`) |

#### Command Form (Add + Edit) - `media/modals/command-form.js`

One set of IDs serves both modes; only the visible labels differ.

| Button ID / Class | Purpose | Availability |
| - | - | - |
| `btn-command-form-submit` | Submit the form. Label is "Add Command" in add mode and "Save Changes" in edit mode | Always |
| `btn-command-form-cancel` | Discard the form buffer and return to the originating tab | Always |
| `btn-insert-auto-var` | Open the auto variable popover next to the Command Template label | Only when `state.autoVariables` is not empty |
| `.auto-var-chip` | Insert the chip's `data-token` (e.g. `${@date}`) at the template caret and close the popover | Inside the open popover |
| `.btn-open-enum-manager` | Open the Enum values manager for a specific variable (`data-var-name`) | Only for a variable whose Type is Enum |
| `.variable-form-toggle` | On/Off switch of a Toggle variable; sets its state in the active scope of the form buffer | Only for a variable whose Type is Toggle |
| `.toggle-option-3` | Switch scope preference (`Local` / `Off` / `Global`) for a variable, within a `variable-remember-toggle` container | Only when template has variables |

---

### Part 2 — Row Action Buttons (`actions-cell`)

Buttons rendered per command row by `renderActionsCell()` in `media/utils.js`. They carry no `id` — identified by CSS class + `data-command-id` attribute. Bound in `bindCommandActionButtons()` in `media/tabs/commands.js`.

| CSS Class | Purpose | Availability |
| - | - | - |
| `.btn-run` | Open the run confirmation modal for the command | All tabs |
| `.btn-copy` | Copy the command text to clipboard | All tabs; hideable (`copy`) |
| `.btn-use` | Paste the command into the active terminal input (disabled for multi-line commands) | All tabs; hideable (`insert`) |
| `.btn-edit` | Open the edit command form | Commands + Search tabs (`showEdit: true`) |
| `.btn-delete-command` | Open the delete confirmation modal for the command | Commands + Search tabs (`showDelete: true`) |
| `.btn-add-favorite` | Add command to favorites; left-click = quick add to current scope, CTRL+click = open manage panel | Commands + Recent + Search tabs (`favoriteStyle: "favorite"`); hideable (`favorite`) |
| `.btn-unfavorite` | Remove command from favorites; left-click = confirmation modal, CTRL+click = open manage panel | Favorites tab (`favoriteStyle: "unfavorite"`) |
| `.btn-goto-command` | Navigate to the command in the Commands tab and highlight its row | Recent + Favorites tabs (`showGoto: true`) |
| `.btn-explain` | Open the AI Explain modal for the command in the `runBox.aiExplainLanguage` language; CTRL/Cmd+click opens a language picker first. Sends the raw command text to `explainWithAI` and displays the Markdown result. Uses `data-command` attribute (raw command template) | Commands + Search tabs (`showEdit: true`); hideable (`explain`) |

**Hideable buttons:** `renderActionsCell()` reads `uiState.actionButtonsVisibility` (`{ favorite, insert, copy, explain }`, all `true` by default) and does not render a button whose flag is `false`. The flags are set from the "Action Buttons" section of the "Show/Hide Columns" dropdown in the Commands tab and apply to the Commands, Favorites, Recent and Search tabs. `insert` hides both the normal `.btn-use` and the disabled multi-line variant, which has no CSS class. `.btn-run`, `.btn-edit`, `.btn-delete-command`, `.btn-unfavorite` and `.btn-goto-command` are never hidden. `.btn-unfavorite` stays so a command can always be removed from the Favorites tab.

> **Binding location:** `.btn-goto-command` is bound in `bindCommandsTabEvents()`. `.btn-add-favorite` is bound in `bindCommandActionButtons()`. `.btn-unfavorite` is bound in `bindFavoritesTabEvents()` in `media/tabs/favorites.js`. All other row action buttons are bound in `bindCommandActionButtons()` in `media/tabs/commands.js`.

---

### Notable CSS Classes Added

| Class | Description |
| - | - |
| `.scope-value-dot` | Always-visible dot on each `[Local/Off/Global]` button; dim by default |
| `.scope-value-dot.has-value` | Bright blue — applied when that scope has a stored value (toggled via JS, no re-render) |
| `.selected-command-row` | Dashed outline highlight applied to the currently selected command row (`<tr>`) |
| `.workspace-selector-bar` | Flex container that wraps the workspace folder label and dropdown in multi-root mode — replaces `.workspace-label` when `state.workspaceFolders.length > 1` |
| `.workspace-selector-label` | Label element inside `.workspace-selector-bar` showing the folder icon and text "Workspace folder:" |
