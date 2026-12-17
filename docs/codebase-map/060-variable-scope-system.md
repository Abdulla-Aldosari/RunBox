# Variable Scope System

Variables support three storage scopes. The `[Local | Off | Global]` toggle on each variable row controls the **active preference** — not where the value is exclusively saved. Each scope stores its value independently.

| Scope | Storage | Behavior |
| - | - | - |
| **Local** | `.vscode/runbox.data.json` (workspace) | Value saved per-workspace; shown when that workspace is open |
| **Global** | `~/.runbox/data.json` | Value shared across all workspaces |
| **Off** | In-memory only (never written to disk) | Value available for current session only; cleared on extension reload |

## Key Design Rules

- Saving Local does **not** delete Global, and vice versa.
- The toggle is a **preference** (which scope to display/use), not an exclusive assignment.
- `getCommandDraft(commandId)` returns the **resolved value** based on the current preference (read-only computed).
- To read/write scope values directly, use the scope-specific draft getters.

## Scope Draft Functions (in `media/utils.js`)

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

## `uiState` Scope-Related Fields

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

## `variableInputState` Buffer Fields

The variable input modal uses **in-memory buffers** so that Cancel never writes to disk:

```js
variableInputState = {
  localScopeBuffer: {}, // Temp buffer for "local" scope edits — written to scope draft only on Confirm
  globalScopeBuffer: {}, // Temp buffer for "global" scope edits
  sessionScopeBuffer: {}, // Temp buffer for "off" scope edits
};
```

## `commandFormBuffer` Scope Fields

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

## Variable Types (Text / Toggle / Enum)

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

## Scope Indicator Dot (`.scope-value-dot`)

Each `[Local | Off | Global]` toggle button contains a `<span class="scope-value-dot">` that is **always visible**:

- Default state (dim): that scope has no stored value
- `.has-value` class (bright blue): that scope has a stored value
