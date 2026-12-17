/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/modals/command-form.js
// Single source of truth for the Command form UI (both "add" and "edit" modes).
// Rendered as a full tab: "add" when uiState.activeTab === "add",
// "edit" when uiState.editingCommandId is set.
// Loads after run-confirm.js (renderToggleSwitch3 dependency).

// DOM binding key used in data-command-id for every variable row inside this form.
// It is never used as a storage key — all form data lives in commandFormBuffer.
const COMMAND_FORM_CTX = "__form__";

// Tracks the window "resize" listener bound only while the Command form is open.
// Kept scoped to this form (bound in bindCommandFormTemplateInput, unbound in
// closeCommandForm) so it never lingers across other tabs/pages of the extension.
let _templateResizeHandler = null;
let _templateResizeTimer = null;

// Tracks the document-level "click"/"keydown" handler that closes the auto variable
// popover. At most one is bound at a time; it removes itself once the picker is gone.
let _autoVarPickerDocHandler = null;

/**
 * Returns the user-defined variable names of a template
 * (${@name} auto variable tokens are never matched by collectVariables).
 * @param {string} template
 * @returns {string[]}
 */
function getUserVariableNames(template) {
  return collectVariables([template || ""]);
}

/**
 * Renders the transparency indicator below the "Target Shell" field, showing
 * whether the current selection actually resolves to a terminal profile
 * configured on this machine. Hovering it reveals the full executable path
 * and, when more than one profile shares the same resolved shell, which
 * other profile names are considered equivalent. Returns an empty string for
 * "Any Shell" (nothing to describe).
 * @param {string} targetShell
 * @returns {string}
 */
function renderTargetShellCheck(targetShell) {
  const info = describeShellSelection(targetShell);
  if (!info) {
    return "";
  }

  if (info.status === "matched") {
    const tooltipLines = [`Resolves to: ${escapeHtml(info.profile.shellPath)}`];
    if (info.duplicates.length > 0) {
      const names = info.duplicates
        .map(function (p) {
          return escapeHtml(p.name);
        })
        .join(", ");
      tooltipLines.push(`Also matches: ${names} (same executable)`);
    }
    return `<span class="target-shell-check target-shell-matched" data-tooltip="${tooltipLines.join("<br>")}">${icons.circleCheck} Matches: ${escapeHtml(info.profile.name)}</span>`;
  }

  return `<span class="target-shell-check target-shell-unmatched" data-tooltip="No configured terminal profile resolves to this shell type on this machine.">${icons.exclamationTriangle} No matching profile</span>`;
}

/**
 * Builds the "Target Shell" dropdown options with a dimmed itemClass applied
 * to every shell type that has no matching terminal profile configured on
 * this machine, so the lack of a match is visible directly in the closed
 * list, not only after selecting it. Purely visual — every option remains
 * fully selectable, since Target Shell is a suggestion, never a restriction.
 * "Any Shell" (empty value) is never dimmed.
 * @returns {Array<{value: string, label: string, itemClass?: string}>}
 */
function buildTargetShellOptions() {
  return TARGET_SHELL_OPTIONS.map(function (opt) {
    if (!opt.value) {
      return opt;
    }
    const info = describeShellSelection(opt.value);
    return info && info.status === "matched" ? opt : Object.assign({}, opt, { itemClass: "cs-item-shell-unmatched" });
  });
}

// Isolated working copy of the whole form state, used by BOTH modes.
// The global sources of truth (state.data.commands, commandLocalDrafts, ...)
// are never touched until the user confirms by submitting the form.
const commandFormBuffer = {
  mode: null, // "add" | "edit" | null
  commandId: null, // null in "add" mode

  // Working fields — command metadata
  categoryId: "",
  title: "",
  template: "",
  description: "",
  groupId: "",
  helpUrl: "",
  targetShell: "",
  variableMeta: "{}", // JSON.stringify of the variableMeta object

  // Working fields — variable scope data
  local: {}, // { [varName]: value }
  global: {}, // { [varName]: value }
  session: {}, // { [varName]: value }
  remember: {}, // { [varName]: "local"|"global"|"off" }

  // Data set aside when a variable's type changes, restored if the user switches
  // back before saving: { [varName]: { enumValues, toggleValue, textValues, toggleValues } }.
  // textValues/toggleValues hold { local, global, session } for that variable.
  _typeStash: {},

  // Private originals — captured at form-open time for change detection
  _orig: null,
  // Variable names after the last template edit — used to detect renames
  _prevVarNames: [],
  // Snapshot of the raw command object as it was on disk when the form opened,
  // used to build an edit-edit conflict fingerprint (see computeFingerprint()
  // below and lib/normalize.js computeCommandFingerprint). null in "add" mode.
  _capturedCommand: null,

  /**
   * Opens the form in "add" mode for a category.
   * @param {object} category - Category the new command belongs to
   * @param {string} [presetGroupId] - Group pre-selected from the active filter
   */
  captureNew(category, presetGroupId) {
    this.mode = "add";
    this.commandId = null;
    this.categoryId = category ? category.id : "";
    this.title = "";
    this.template = "";
    this.description = "";
    this.groupId = presetGroupId || "";
    this.helpUrl = "";
    this.targetShell = "";
    this.variableMeta = "{}";
    this.local = {};
    this.global = {};
    this.session = {};
    this.remember = {};
    this._typeStash = {};
    this._orig = null;
    this._prevVarNames = [];
    this._capturedCommand = null;
  },

  /**
   * Opens the form in "edit" mode for an existing command.
   * @param {object} command
   */
  capture(command) {
    this.mode = "edit";
    this.commandId = command.id;
    this._capturedCommand = Object.assign({}, command);
    // Workspace commands have no categoryId field — map them to the pseudo-category ID
    // so getSelectedCategory()/getSelectedCategoryGroups() resolve correctly for this form.
    this.categoryId = command.categoryId || (isWorkspaceCommand(command.id) ? CURRENT_WORKSPACE_CATEGORY_ID : "");
    this.title = command.title || "";
    this.template = command.command || "";
    this.description = command.description || "";
    this.groupId = command.groupId || "";
    this.helpUrl = command.helpUrl || "";
    this.targetShell = command.targetShell || "";
    this.variableMeta = JSON.stringify(command.variableMeta || {});
    this.local = Object.assign({}, getCommandLocalDraft(command.id));
    this.global = Object.assign({}, getCommandGlobalDraft(command.id));
    this.session = Object.assign({}, getCommandSessionDraft(command.id));
    this.remember = Object.assign({}, getCommandRemember(command.id));
    this._typeStash = {};
    this._prevVarNames = getUserVariableNames(this.template);

    this._orig = {
      categoryId: this.categoryId,
      title: this.title,
      template: this.template,
      description: this.description,
      groupId: this.groupId,
      helpUrl: this.helpUrl,
      targetShell: this.targetShell,
      variableMeta: this.variableMeta,
      local: Object.assign({}, this.local),
      global: Object.assign({}, this.global),
      session: Object.assign({}, this.session),
      remember: Object.assign({}, this.remember),
    };
  },

  /**
   * True when any field differs from the captured original.
   * Always true in "add" mode (no original to compare against).
   * @returns {boolean}
   */
  hasChanged() {
    const o = this._orig;
    if (!o) {
      return true;
    }
    if (this.categoryId !== o.categoryId) return true;
    if (this.title !== o.title) return true;
    if (this.template !== o.template) return true;
    if (this.description !== o.description) return true;
    if (this.groupId !== o.groupId) return true;
    if ((this.helpUrl || "") !== (o.helpUrl || "")) return true;
    if ((this.targetShell || "") !== (o.targetShell || "")) return true;
    if (this.variableMeta !== o.variableMeta) return true;
    if (JSON.stringify(this.local) !== JSON.stringify(o.local)) return true;
    if (JSON.stringify(this.global) !== JSON.stringify(o.global)) return true;
    if (JSON.stringify(this.session) !== JSON.stringify(o.session)) return true;
    if (JSON.stringify(this.remember) !== JSON.stringify(o.remember)) return true;
    return false;
  },

  clear() {
    this.mode = null;
    this.commandId = null;
    this.categoryId = this.title = this.template = this.description = "";
    this.groupId = this.helpUrl = this.targetShell = "";
    this.variableMeta = "{}";
    this.local = {};
    this.global = {};
    this.session = {};
    this.remember = {};
    this._typeStash = {};
    this._orig = null;
    this._prevVarNames = [];
    this._capturedCommand = null;
  },

  /**
   * Scope source used to paint the scope indicator dots.
   * @returns {{ local: object, global: object }}
   */
  scopeSource() {
    return { local: this.local, global: this.global };
  },

  /**
   * Returns the mutable value map of a scope.
   * @param {string} scope - "local" | "global" | anything else (session)
   * @returns {object}
   */
  scopeDraft(scope) {
    if (scope === "local") {
      return this.local;
    }
    if (scope === "global") {
      return this.global;
    }
    return this.session;
  },

  /** @returns {object} Parsed variableMeta */
  getMeta() {
    return this.variableMeta ? JSON.parse(this.variableMeta) : {};
  },

  /** @param {object} meta */
  setMeta(meta) {
    this.variableMeta = JSON.stringify(meta || {});
  },

  /**
   * @param {string} name - variable name
   * @returns {"text"|"toggle"|"enum"}
   */
  getVarType(name) {
    const entry = this.getMeta()[name];
    if (entry && entry.type === "enum") {
      return "enum";
    }
    if (entry && entry.type === "toggle") {
      return "toggle";
    }
    return "text";
  },

  /**
   * Changes a variable's type. Text and Enum share the same scope values; a
   * Toggle stores its On/Off state there instead, so switching between a text
   * kind and Toggle sets the current scope values aside and restores the ones
   * kept from that variable's last visit to the other kind. A new Toggle takes
   * its value from the text value of the active scope.
   * @param {string} name - variable name
   * @param {"text"|"toggle"|"enum"} newType
   */
  setVarType(name, newType) {
    const oldType = this.getVarType(name);
    if (oldType === newType) {
      return;
    }

    const meta = this.getMeta();
    if (!this._typeStash[name]) {
      this._typeStash[name] = {};
    }
    const stash = this._typeStash[name];
    if (oldType === "enum") {
      stash.enumValues = meta[name].enumValues;
    } else if (oldType === "toggle") {
      stash.toggleValue = meta[name].value;
    }
    delete meta[name];

    const oldKind = oldType === "toggle" ? "toggle" : "text";
    const newKind = newType === "toggle" ? "toggle" : "text";
    let seedValue = "";
    if (oldKind !== newKind) {
      const activeValue = this.scopeDraft(this.remember[name] || "off")[name];
      seedValue = typeof activeValue === "string" && activeValue !== RUNBOX_EMPTY_VALUE ? activeValue.trim() : "";
      stash[`${oldKind}Values`] = { local: this.local[name], global: this.global[name], session: this.session[name] };
      const restore = stash[`${newKind}Values`] || {};
      for (const scope of ["local", "global", "session"]) {
        if (restore[scope] !== undefined) {
          this[scope][name] = restore[scope];
        } else {
          delete this[scope][name];
        }
      }
    }

    if (newType === "enum") {
      meta[name] = { type: "enum", enumValues: stash.enumValues || [] };
    } else if (newType === "toggle") {
      meta[name] = { type: "toggle", value: stash.toggleValue !== undefined ? stash.toggleValue : seedValue };
    }
    this.setMeta(meta);
  },

  /**
   * Sets the value a Toggle variable inserts while its switch is On.
   * @param {string} name - variable name
   * @param {string} value
   */
  setToggleValue(name, value) {
    const meta = this.getMeta();
    if (meta[name] && meta[name].type === "toggle") {
      meta[name].value = value;
      this.setMeta(meta);
    }
  },

  /**
   * @param {string} name - variable name
   * @returns {boolean} true when the Toggle is On in the variable's active scope
   */
  getToggleState(name) {
    return this.scopeDraft(this.remember[name] || "off")[name] === RUNBOX_TOGGLE_ON;
  },

  /**
   * Stores a Toggle's On/Off state in the variable's active scope. Off is stored
   * as no value, the same way the variable input modal saves it.
   * @param {string} name - variable name
   * @param {boolean} isOn
   */
  setToggleState(name, isOn) {
    const draft = this.scopeDraft(this.remember[name] || "off");
    if (isOn) {
      draft[name] = RUNBOX_TOGGLE_ON;
    } else {
      delete draft[name];
    }
  },
};

const VARIABLE_TYPE_OPTIONS = [
  { value: "text", label: "Text", tooltip: "Any value typed in a text field" },
  { value: "toggle", label: "Toggle", tooltip: "A fixed value switched On or Off before running.<br>On inserts the value, Off leaves the variable out" },
  { value: "enum", label: "Enum", tooltip: "A value picked from a list" },
];

// ─── Render ───────────────────────────────────────────────────────────────────

/**
 * Renders the "Insert variable" link and its popover of auto variable chips,
 * shown in the Command Template label row. Returns "" when no auto variables
 * are available so no dead link is shown.
 * @returns {string} HTML string
 */
function renderAutoVariablePicker() {
  const autoVars = state.autoVariables || [];
  if (autoVars.length === 0) {
    return "";
  }

  const chips = autoVars
    .map(function (varDef) {
      // The tooltip system injects data-tooltip through innerHTML, so the value is HTML-escaped before attribute-escaping.
      const tooltipValue = escapeAttr(escapeHtml(varDef.currentValue || "—"));
      return `<button type="button" class="auto-var-chip" data-token="${escapeAttr(varDef.token)}" data-tooltip-header="${escapeAttr(varDef.label)}" data-tooltip="${tooltipValue}" data-tooltip-footer="${escapeAttr(varDef.description)}">@${escapeHtml(varDef.name)}</button>`;
    })
    .join("");

  return `
    <div class="auto-var-picker" id="auto-var-picker">
      <button type="button" class="template-var-insert-btn" id="btn-insert-auto-var" aria-haspopup="true" aria-expanded="false" data-tooltip="Insert an auto variable at the cursor" data-tooltip-pos="left"><span class="template-var-insert-glyph" aria-hidden="true">{@}</span>Insert variable</button>
      <div class="auto-var-popover" id="auto-var-popover" role="group" aria-label="Auto variables">
        <div class="auto-var-popover-hint">Click a variable to insert it at the cursor</div>
        <div class="auto-var-chips">${chips}</div>
      </div>
    </div>
  `;
}

/**
 * Renders the Command Variables block of the form.
 * @param {string[]} variables - User-defined variable names in the template
 * @returns {string} HTML string
 */
function renderCommandFormVariables(variables) {
  if (!variables.length) {
    return "";
  }

  const meta = commandFormBuffer.getMeta();
  const scopeSource = commandFormBuffer.scopeSource();
  const isWsCmd = isCurrentWorkspaceCategory(commandFormBuffer.categoryId);

  const rows = variables
    .map(function (name) {
      const pref = commandFormBuffer.remember[name] || "off";
      const rawVal = commandFormBuffer.scopeDraft(pref)[name];
      const value = rawVal !== undefined ? rawVal : "";
      const isEmptyVal = value === RUNBOX_EMPTY_VALUE;
      const displayVal = isEmptyVal ? "[EmptyValue]" : value;
      const varMeta = meta[name];
      const varType = commandFormBuffer.getVarType(name);
      const enumCount = varType === "enum" ? varMeta.enumValues.length : 0;
      const inputId = `command-form-var-${name}`;

      const valueField =
        varType === "toggle"
          ? `<input class="input variable-toggle-value-input" id="${escapeAttr(inputId)}" data-variable-name="${escapeAttr(name)}" value="${escapeAttr(varMeta.value || "")}" placeholder="Value used when the switch is On (required)" aria-required="true" />`
          : `<input class="input variable-input" id="${escapeAttr(inputId)}" data-command-id="${COMMAND_FORM_CTX}" data-variable-name="${escapeAttr(name)}" data-scope="${escapeAttr(pref)}" value="${escapeAttr(displayVal)}" placeholder="Enter value..."${isEmptyVal ? ' readonly data-is-empty-value="true"' : ""} />`;

      // Control shown next to the Type dropdown: Set Enum for an Enum, the On/Off
      // switch of the active scope for a Toggle, nothing for Text
      let typeCompanion = "";
      if (varType === "enum") {
        typeCompanion = `<button type="button" class="btn small ${enumCount > 0 ? "primary" : "secondary"} btn-open-enum-manager" data-var-name="${escapeAttr(name)}" data-tooltip="Manage Enum values for this variable">${icons.adjustments} ${enumCount > 0 ? `Enum (${enumCount})` : "Set Enum"}</button>`;
      } else if (varType === "toggle") {
        typeCompanion = renderVariableToggleSwitch(`command-form-toggle-${name}`, name, commandFormBuffer.getToggleState(name), "variable-form-toggle");
      }

      return `
              <div class="variable-row">
                <label class="variable-name" for="${escapeAttr(inputId)}">\${${escapeHtml(name)}}</label>
                ${valueField}
                ${renderToggleSwitch3(COMMAND_FORM_CTX, name, pref, "variable-remember-toggle", scopeSource, isWsCmd)}
                <div class="variable-type-cell${typeCompanion ? " has-companion" : ""}" data-variable-name="${escapeAttr(name)}">
                  ${renderCustomSelect(`var-type-wrap-${name}`, `var-type-btn-${name}`, `var-type-menu-${name}`, VARIABLE_TYPE_OPTIONS, varType, "cs-btn-sm", false, "cs-wrap-full")}
                  ${typeCompanion ? `<div class="variable-type-companion">${typeCompanion}</div>` : ""}
                </div>
              </div>
            `;
    })
    .join("");

  return `
        <div class="full-width mt-5">
          <h3>Command Variables:</h3>
          <div class="variables-list">
            <div class="variable-row">
              <span></span>
              <span></span>
              <span class="muted vars-store-location" data-tooltip="Local = saved per workspace only<br>Global = saved across all workspaces<br>Off = not saved<br>For a Toggle, this is where its On/Off state is kept">Variables store location</span>
              <span class="muted vars-type-heading" data-tooltip="Text = typed value<br>Toggle = fixed value switched On or Off<br>Enum = value picked from a list">Type</span>
            </div>
            ${rows}
            <div class="variable-row">
              <span></span>
              <p class="muted variables-empty-hint"><span class="variables-hint-item" data-tooltip="Set the focused variable as an empty value"><kbd>${MOD_KEY_LABEL}+Shift+E</kbd> Set empty value</span></p>
              <span></span>
              <span></span>
            </div>
          </div>
        </div>
  `;
}

/**
 * Renders the Command form. Single HTML source for both modes.
 * @param {string} mode - "add" | "edit"
 * @returns {string} HTML string
 */
function renderCommandForm(mode) {
  const isEdit = mode === "edit";
  const command = isEdit ? getEditingCommand() : null;

  if (isEdit) {
    if (!command) {
      return `
      <section class="card">
        <p>Select command edit from Commands tab.</p>
      </section>
    `;
    }
    if (commandFormBuffer.mode !== "edit" || commandFormBuffer.commandId !== command.id) {
      commandFormBuffer.capture(command);
    }
  } else {
    const selectedCategory = getSelectedCategory();
    if (!selectedCategory) {
      return `
      <section class="card">
        <p>Add a category first in Categories &amp; Groups tab.</p>
      </section>
    `;
    }
    if (commandFormBuffer.mode !== "add") {
      commandFormBuffer.captureNew(selectedCategory, uiState.selectedGroupId && uiState.selectedGroupId !== "all" ? uiState.selectedGroupId : "");
    }
  }

  const allCategories = state.data.categories || [];
  const isBufferCurrentWorkspace = isCurrentWorkspaceCategory(commandFormBuffer.categoryId);
  const category = isBufferCurrentWorkspace
    ? { id: CURRENT_WORKSPACE_CATEGORY_ID, title: "Current Workspace", groups: state.workspaceCommands.groups || [] }
    : allCategories.find(function (cat) {
        return cat.id === commandFormBuffer.categoryId;
      }) || null;
  const groups = category ? category.groups || [] : [];
  const variables = getUserVariableNames(commandFormBuffer.template);
  const originalCategoryId = isEdit ? command.categoryId || (isWorkspaceCommand(command.id) ? CURRENT_WORKSPACE_CATEGORY_ID : "") : "";
  const isMoved = isEdit && commandFormBuffer.categoryId !== originalCategoryId;

  return `
    <section class="card recipe-editor">
      <h2>${isEdit ? "Edit Command" : `Add Command to ( ${escapeHtml(category ? category.title : "")} )`}</h2>
      <form id="form-command-form" class="form-grid add-command-grid">
        <label class="add-command-title">Command Title<input id="command-form-title" class="input" required value="${escapeAttr(commandFormBuffer.title)}" /></label>
        <div class="add-command-template">
        <div class="template-label-row">
          <label for="command-form-template">Command Template (Variables supported)</label>
          ${renderAutoVariablePicker()}
        </div>
        <div class="template-editor-wrap"><div class="template-highlight" aria-hidden="true"></div>
        <textarea id="command-form-template" class="input template-textarea" required placeholder="npm install \${package_name}" rows="1">${escapeHtml(commandFormBuffer.template)}</textarea></div>
        <div class="template-var-legend">

        <span class="legend-item legend-auto hidden" data-tooltip="Reserved variables that are automatically resolved.<br>
        They do not require the user to assign a value."><span class="legend-dot" aria-hidden="true"></span>auto resolved</span>

        <span class="legend-item legend-user hidden" data-tooltip="Variables that are defined by the user.<br>
        Their values must be set by the user."><span class="legend-dot" aria-hidden="true"></span>user defined</span></div>
        </div>
        <label class="full-width">Description<textarea id="command-form-description" class="input" rows="2">${escapeHtml(commandFormBuffer.description)}</textarea></label>
        ${
          isEdit
            ? `<div class="full-width d-grid gap-6 grid-column-auto">
          <span class="groups-label">Category:</span>
          ${renderCustomSelect(
            "command-form-category-wrap",
            "command-form-category-btn",
            "command-form-category-menu",
            (state.workspaceFolder
              ? [
                  {
                    value: CURRENT_WORKSPACE_CATEGORY_ID,
                    label: "Current Workspace",
                    itemClass: "cs-item-current-workspace",
                  },
                ]
              : []
            ).concat(
              allCategories.map(function (cat) {
                return { value: cat.id, label: cat.title };
              })
            ),
            commandFormBuffer.categoryId,
            "cs-btn-sm cs-btn-category", // btnExtraClass
            false, // menuUp
            "cs-wrap-full" // wrapExtraClass
          )}
          ${isMoved ? `<span class="muted move-category-warning">${icons.exclamationTriangle} Moving to new category - (Please select a group from the list below)</span>` : ""}
        </div>`
            : ""
        }
        <div class="full-width d-grid gap-6">
          <span class="groups-label">Groups:</span>
          <div class="inline-tags" id="command-form-groups-tags">
            ${groups.length === 0 ? `<span class="muted">No groups in this category.</span>` : ""}
            ${groups
              .map(function (group) {
                return `<button type="button" class="tag d-focus command-form-group-tag ${commandFormBuffer.groupId === group.id ? "active" : ""}" data-group-id="${escapeAttr(group.id)}">${escapeHtml(group.title)}</button>`;
              })
              .join("")}
          </div>
        </div>
        <label class="full-width">Help URL (optional)<input id="command-form-help-url" class="input" placeholder="https://docs.example.com/command" value="${escapeAttr(commandFormBuffer.helpUrl || "")}" /></label>
        <div class="full-width d-grid gap-6 grid-column-auto">
          <span class="groups-label width-min-content" data-tooltip="Restricts this command to a specific shell.<br>Leave as Any Shell if it works everywhere." data-tooltip-pos="right">Target Shell:</span>
          ${renderCustomSelect(
            "command-form-shell-wrap",
            "command-form-shell-btn",
            "command-form-shell-menu",
            buildTargetShellOptions(),
            commandFormBuffer.targetShell || "",
            "cs-btn-sm width-stretch", // btnExtraClass
            false // menuUp
          )}
          ${renderTargetShellCheck(commandFormBuffer.targetShell)}
        </div>

        <div id="command-form-variables-host" class="contents-host">${renderCommandFormVariables(variables)}</div>
        ${
          isEdit && command.lastRunAt
            ? `
        <div class="full-width mt-5">
          <span class="muted">Last Run: <strong data-tooltip="${escapeAttr(formatDateTime(command.lastRunAt))}">${escapeHtml(timeAgo(command.lastRunAt))}</strong> &nbsp;·&nbsp; ×${command.runCount || 0} runs</span>
        </div>
        `
            : ""
        }
        <div class="row full-width justify-content-flex-end mt-20">
          <button type="submit" class="btn small primary" id="btn-command-form-submit">${isEdit ? "Save Changes" : "Add Command"}</button>
          <button type="button" id="btn-command-form-cancel" class="btn small secondary action">Cancel</button>
        </div>
      </form>
    </section>
  `;
}

// ─── Buffer Mutation Helpers ──────────────────────────────────────────────────

/**
 * Transfers all stored data of a renamed variable (1-to-1 rename only).
 * @param {string} oldName
 * @param {string} newName
 */
function transferVariableData(oldName, newName) {
  ["local", "global", "session", "remember", "_typeStash"].forEach(function (key) {
    const map = commandFormBuffer[key];
    if (map[oldName] !== undefined) {
      map[newName] = map[oldName];
      delete map[oldName];
    }
  });

  const meta = commandFormBuffer.getMeta();
  if (meta[oldName] !== undefined) {
    meta[newName] = meta[oldName];
    delete meta[oldName];
    commandFormBuffer.setMeta(meta);
  }
}

/**
 * Removes every buffered key that is no longer present in the template.
 * Last line of defense against stale keys left by deletions or renames
 * that the 1-to-1 auto-transfer could not detect.
 * @param {string[]} finalVarNames - All variable names of the final template
 */
function pruneOrphanVariables(finalVarNames) {
  ["local", "global", "session", "remember"].forEach(function (key) {
    const map = commandFormBuffer[key];
    Object.keys(map).forEach(function (varName) {
      if (!finalVarNames.includes(varName)) {
        delete map[varName];
      }
    });
  });

  const meta = commandFormBuffer.getMeta();
  Object.keys(meta).forEach(function (varName) {
    if (!finalVarNames.includes(varName)) {
      delete meta[varName];
    }
  });
  commandFormBuffer.setMeta(meta);
}

/**
 * Prepares the buffered variableMeta for saving: trims Toggle values and drops
 * Enum entries without values, so such a variable is saved as Text.
 * Called after validateCommandForm() has accepted every Toggle value.
 */
function finalizeCommandFormMeta() {
  const meta = commandFormBuffer.getMeta();
  Object.keys(meta).forEach(function (varName) {
    const entry = meta[varName];
    if (entry.type === "toggle") {
      entry.value = (entry.value || "").trim();
    } else if (entry.type === "enum" && (!entry.enumValues || entry.enumValues.length === 0)) {
      delete meta[varName];
    }
  });
  commandFormBuffer.setMeta(meta);
}

/**
 * Copies the buffered scope data to the global sources of truth.
 * @param {string} commandId
 */
function flushScopeDataToState(commandId) {
  uiState.commandLocalDrafts[commandId] = Object.assign({}, commandFormBuffer.local);
  uiState.commandGlobalDrafts[commandId] = Object.assign({}, commandFormBuffer.global);
  uiState.commandSessionDrafts[commandId] = Object.assign({}, commandFormBuffer.session);
  uiState.commandRemember[commandId] = Object.assign({}, commandFormBuffer.remember);
}

/**
 * Closes the form, clears the buffer and returns to the originating tab.
 * @param {string|null} savedCommandId - Command row to scroll to after render
 */
function closeCommandForm(savedCommandId) {
  const returnTab = commandFormBuffer.mode === "edit" ? uiState.editSourceTab || "commands" : "commands";
  unbindTemplateResizeListener();
  unbindAutoVariablePickerDocHandler();
  commandFormBuffer.clear();
  uiState.editingCommandId = null;
  uiState.editSourceTab = null;
  uiState.activeTab = returnTab;
  uiState.pendingScrollCommandId = savedCommandId || null;
}

// ─── Events ───────────────────────────────────────────────────────────────────

/**
 * Binds the variable value inputs (typing). The empty-value toggle (Ctrl/Cmd+Shift+E) is applied
 * through applyVariableShortcut() in media/utils.js.
 */
function bindCommandFormVariableInputs() {
  document.querySelectorAll('.variable-input[data-command-id="' + COMMAND_FORM_CTX + '"]').forEach(function (input) {
    input.addEventListener("input", function () {
      const variableName = input.dataset.variableName;
      const scope = input.dataset.scope || commandFormBuffer.remember[variableName] || "off";
      commandFormBuffer.scopeDraft(scope)[variableName] = input.value;

      const toggleContainer = document.querySelector('.variable-remember-toggle[data-command-id="' + COMMAND_FORM_CTX + '"][data-variable-name="' + variableName + '"]');
      updateScopeIndicatorDots(toggleContainer, variableName, commandFormBuffer.scopeSource());
    });
  });
}

/**
 * Binds the 3-way scope toggles. Switching a scope swaps the input value
 * in place without a full re-render.
 */
function bindCommandFormScopeToggles() {
  document.querySelectorAll('.variable-remember-toggle[data-command-id="' + COMMAND_FORM_CTX + '"]').forEach(function (container) {
    container.querySelectorAll(".toggle-option-3").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) {
          return;
        }

        const variableName = container.dataset.variableName;
        const newScope = btn.dataset.value;
        const inputEl = document.querySelector('.variable-input[data-command-id="' + COMMAND_FORM_CTX + '"][data-variable-name="' + variableName + '"]');

        // Step 1: Save the current input value into the currently active scope
        if (inputEl) {
          const currentActiveBtn = container.querySelector(".toggle-option-3.active");
          const currentScope = currentActiveBtn ? currentActiveBtn.dataset.value : "off";
          const currentVal = inputEl.dataset.isEmptyValue === "true" ? RUNBOX_EMPTY_VALUE : inputEl.value;
          commandFormBuffer.scopeDraft(currentScope)[variableName] = currentVal;
        }

        // Step 2: Move the active class
        container.querySelectorAll(".toggle-option-3").forEach(function (b) {
          b.classList.remove("active");
        });
        btn.classList.add("active");

        // Step 3: Update the scope preference
        commandFormBuffer.remember[variableName] = newScope;

        // Step 4: Load the new scope value into the input
        if (inputEl) {
          const newVal = commandFormBuffer.scopeDraft(newScope)[variableName] || "";
          const isEmptyValue = newVal === RUNBOX_EMPTY_VALUE;
          inputEl.value = isEmptyValue ? "[EmptyValue]" : newVal;
          inputEl.readOnly = isEmptyValue;
          if (isEmptyValue) {
            inputEl.setAttribute("data-is-empty-value", "true");
          } else {
            inputEl.removeAttribute("data-is-empty-value");
          }
          inputEl.removeAttribute("data-pre-empty-value");
          inputEl.setAttribute("data-scope", newScope);
        }

        // Step 4b: A Toggle shows the On/Off state kept in the new scope
        const toggleSwitchEl = document.querySelector('.variable-form-toggle[data-variable-name="' + variableName + '"]');
        if (toggleSwitchEl) {
          setVariableToggleSwitch(toggleSwitchEl, commandFormBuffer.getToggleState(variableName));
        }

        // Step 5: Repaint the scope indicator dots
        updateScopeIndicatorDots(container, variableName, commandFormBuffer.scopeSource());
      });
    });
  });
}

/**
 * Binds the value inputs of Toggle variables. The value is part of the command
 * (variableMeta), so it is the same in every scope.
 */
function bindCommandFormToggleValueInputs() {
  document.querySelectorAll(".variable-toggle-value-input").forEach(function (input) {
    input.addEventListener("input", function () {
      commandFormBuffer.setToggleValue(input.dataset.variableName, input.value);
    });
  });
}

/**
 * Binds the On/Off switches of Toggle variables. The state goes to the
 * variable's active scope in the form buffer; Save applies it.
 */
function bindCommandFormToggleSwitches() {
  document.querySelectorAll(".variable-form-toggle").forEach(function (switchEl) {
    switchEl.addEventListener("click", function () {
      const variableName = switchEl.dataset.variableName;
      const isOn = switchEl.getAttribute("aria-checked") !== "true";
      commandFormBuffer.setToggleState(variableName, isOn);
      setVariableToggleSwitch(switchEl, isOn);

      const toggleContainer = document.querySelector('.variable-remember-toggle[data-command-id="' + COMMAND_FORM_CTX + '"][data-variable-name="' + variableName + '"]');
      updateScopeIndicatorDots(toggleContainer, variableName, commandFormBuffer.scopeSource());
    });
  });
}

/**
 * Binds the Type dropdown (Text / Toggle / Enum) of each variable row.
 * A change repaints the variables block, then returns focus to the dropdown.
 */
function bindCommandFormTypeSelects() {
  document.querySelectorAll(".variable-type-cell[data-variable-name]").forEach(function (cell) {
    const varName = cell.dataset.variableName;
    bindCustomSelect(`var-type-wrap-${varName}`, `var-type-btn-${varName}`, `var-type-menu-${varName}`, function (newType) {
      commandFormBuffer.setVarType(varName, newType);
      refreshCommandFormVariables();
      const typeButton = document.getElementById(`var-type-btn-${varName}`);
      if (typeButton) {
        typeButton.focus();
      }
    });
  });
}

/**
 * Binds the "Set Enum / Enum (n)" buttons. Enum values are always read from
 * and written back to the form buffer.
 */
function bindCommandFormEnumButtons() {
  document.querySelectorAll(".btn-open-enum-manager").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const varName = btn.dataset.varName;
      const meta = commandFormBuffer.getMeta()[varName];
      const currentEnumValues =
        meta && meta.type === "enum" && meta.enumValues
          ? meta.enumValues.map(function (item) {
              return Object.assign({}, item);
            })
          : [];

      enumManagerState = {
        visible: true,
        varName,
        enumValues: currentEnumValues,
        editIndex: null,
        editTitle: "",
        editValue: "",
        editDescription: "",
      };
      render();
    });
  });
}

/**
 * Binds a window "resize" listener (debounced) that re-measures the template
 * textarea height while the Command form is open. autoResizeTextarea() only
 * computes height at render time, so narrowing the webview can wrap the
 * template text into more lines without the element growing to fit, hiding
 * the overflow instead of expanding or scrolling. Scoped to the form's
 * lifetime only — bound here, unbound in closeCommandForm().
 */
function bindTemplateResizeListener() {
  if (_templateResizeHandler) {
    return;
  }
  _templateResizeHandler = function () {
    clearTimeout(_templateResizeTimer);
    _templateResizeTimer = setTimeout(function () {
      const el = document.getElementById("command-form-template");
      if (el) {
        autoResizeTextarea(el);
        updateTemplateHighlight(el);
      }
    }, 30);
  };
  window.addEventListener("resize", _templateResizeHandler);
}

/**
 * Removes the window "resize" listener bound by bindTemplateResizeListener().
 * Called whenever the Command form closes so it never lingers on other tabs.
 */
function unbindTemplateResizeListener() {
  if (_templateResizeHandler) {
    window.removeEventListener("resize", _templateResizeHandler);
    _templateResizeHandler = null;
  }
  clearTimeout(_templateResizeTimer);
  _templateResizeTimer = null;
}

/**
 * Binds the template textarea: keeps the buffer in sync, auto-transfers data
 * on a 1-to-1 variable rename, then repaints only the variables block.
 */
function bindCommandFormTemplateInput() {
  const templateInput = document.getElementById("command-form-template");
  if (!templateInput) {
    return;
  }

  bindTemplateResizeListener();

  templateInput.addEventListener("input", function () {
    commandFormBuffer.template = templateInput.value;

    const newVarNames = getUserVariableNames(commandFormBuffer.template);
    const prevVarNames = commandFormBuffer._prevVarNames;
    const orphaned = prevVarNames.filter(function (name) {
      return !newVarNames.includes(name);
    });
    const added = newVarNames.filter(function (name) {
      return !prevVarNames.includes(name);
    });

    if (orphaned.length === 1 && added.length === 1) {
      transferVariableData(orphaned[0], added[0]);
    }

    commandFormBuffer._prevVarNames = newVarNames;

    // Repaint only the variables block: re-rendering the whole app would
    // replace this textarea and discard its native undo/redo history.
    refreshCommandFormVariables();
    autoResizeTextarea(templateInput);
    updateTemplateHighlight(templateInput);
  });
}

/**
 * Removes the document-level handler that closes the auto variable popover.
 */
function unbindAutoVariablePickerDocHandler() {
  if (_autoVarPickerDocHandler) {
    document.removeEventListener("click", _autoVarPickerDocHandler);
    document.removeEventListener("keydown", _autoVarPickerDocHandler);
    _autoVarPickerDocHandler = null;
  }
}

/**
 * Binds the "Insert variable" link: opens/closes the popover, inserts the clicked
 * chip's token at the template caret and closes the popover after every insertion.
 * Mouse presses on the link and chips are prevented from moving focus, so the
 * textarea keeps its caret and selection.
 */
function bindAutoVariablePicker() {
  unbindAutoVariablePickerDocHandler();

  const picker = document.getElementById("auto-var-picker");
  const toggle = document.getElementById("btn-insert-auto-var");
  const popover = document.getElementById("auto-var-popover");
  const textarea = document.getElementById("command-form-template");
  if (!picker || !toggle || !popover || !textarea) {
    return;
  }

  // Until the user focuses the field there is no real caret, so insertion appends to the end.
  let caretKnown = false;
  textarea.addEventListener("focus", function () {
    caretKnown = true;
  });

  const setOpen = function (open) {
    popover.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  };

  picker.addEventListener("mousedown", function (e) {
    if (e.target.closest(".template-var-insert-btn, .auto-var-chip")) {
      e.preventDefault();
    }
  });

  toggle.addEventListener("click", function () {
    setOpen(!popover.classList.contains("open"));
  });

  popover.querySelectorAll(".auto-var-chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      insertTextAtCursor(textarea, chip.dataset.token, caretKnown);
      caretKnown = true;
      setOpen(false);
    });
  });

  _autoVarPickerDocHandler = function (e) {
    if (!document.getElementById("auto-var-picker")) {
      unbindAutoVariablePickerDocHandler();
      return;
    }
    if (e.type === "keydown") {
      if (e.key === "Escape" && popover.classList.contains("open")) {
        setOpen(false);
        toggle.focus();
      }
      return;
    }
    if (!picker.contains(e.target)) {
      setOpen(false);
    }
  };
  document.addEventListener("click", _autoVarPickerDocHandler);
  document.addEventListener("keydown", _autoVarPickerDocHandler);
}

/**
 * Repaints only the Command Variables block and re-binds its events.
 * The template textarea is left untouched so its native undo history survives.
 */
function refreshCommandFormVariables() {
  const host = document.getElementById("command-form-variables-host");
  if (!host) {
    return;
  }
  host.innerHTML = renderCommandFormVariables(getUserVariableNames(commandFormBuffer.template));
  bindCommandFormVariableBlock();
}

/**
 * Binds every control of the Command Variables block.
 */
function bindCommandFormVariableBlock() {
  bindCommandFormVariableInputs();
  bindCommandFormToggleValueInputs();
  bindCommandFormToggleSwitches();
  bindCommandFormScopeToggles();
  bindCommandFormTypeSelects();
  bindCommandFormEnumButtons();
}

/**
 * Briefly pulses every group tag in the form (color/glow only, no scaling)
 * so the user can quickly locate the Groups list after a "select a group"
 * validation error. Called after render() so the freshly rebuilt DOM is used.
 */
function pulseCommandFormGroupTags() {
  document.querySelectorAll(".command-form-group-tag").forEach(function (tag) {
    tag.classList.remove("command-form-group-tag-pulse");
    void tag.offsetWidth; // force reflow to restart the animation
    tag.classList.add("command-form-group-tag-pulse");
    tag.addEventListener(
      "animationend",
      function () {
        tag.classList.remove("command-form-group-tag-pulse");
      },
      { once: true }
    );
  });
}

/**
 * Validates the buffer and reports the first problem found.
 * @returns {string|null} Error key ("title" | "template" | "toggle:<varName>" | "group"), or null when valid
 */
function validateCommandForm() {
  if (commandFormBuffer.title.length < 3) {
    showError("Command Title must be at least 3 characters.");
    return "title";
  }
  if (!commandFormBuffer.template) {
    showError("Command Template is required.");
    return "template";
  }
  const meta = commandFormBuffer.getMeta();
  const emptyToggle = getUserVariableNames(commandFormBuffer.template).find(function (name) {
    const entry = meta[name];
    if (!entry || entry.type !== "toggle") {
      return false;
    }
    const value = (entry.value || "").trim();
    return !value || value === RUNBOX_EMPTY_VALUE;
  });
  if (emptyToggle) {
    showError(`The Toggle variable \${${emptyToggle}} needs a value. It is inserted in the command while its switch is On.`);
    return `toggle:${emptyToggle}`;
  }
  if (!commandFormBuffer.groupId) {
    showError("Please select a group from the list below.");
    return "group";
  }
  return null;
}

/**
 * Renders the edit-edit conflict modal, shown when the extension reports that
 * another VS Code window changed this exact command between this form opening
 * and this save (see editConflictState in media/state.js).
 * @returns {string} HTML string, or "" when not visible
 */
function renderEditConflictModal() {
  if (!editConflictState.visible) {
    return "";
  }

  const current = editConflictState.currentCommand;

  return `
    <div class="modal-overlay" id="edit-conflict-overlay" data-dismiss-on-outside-click="false">
      <div class="modal-box">
        <h3>${icons.exclamationTriangle} This command was changed elsewhere</h3>
        <p class="modal-description">
          Another VS Code window saved changes to this command while you were editing it here.
        </p>
        ${
          current
            ? `
        <p class="delete-confirm-command-name">${escapeHtml(current.title || "")}</p>
        <pre class="modal-command-preview">${highlightTemplateHtml(current.command || "")}</pre>
        `
            : ""
        }
        <p class="modal-description">Choose how to proceed. Your edits are not lost yet.</p>
        <div class="row justify-content-flex-end">
          <button class="btn small danger min-w65" id="btn-edit-conflict-overwrite" data-tooltip="Save your version, replacing the other window's change">Overwrite anyway</button>
          <button class="btn small secondary action min-w65" id="btn-edit-conflict-discard">Discard my changes</button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Binds the edit-edit conflict modal's two action buttons.
 */
function bindEditConflictModalEvents() {
  const overwriteButton = document.getElementById("btn-edit-conflict-overwrite");
  if (overwriteButton) {
    overwriteButton.addEventListener("click", function () {
      const scope = editConflictState.pendingScope;
      const command = editConflictState.pendingCommand;
      editConflictState = { visible: false, currentCommand: null, pendingScope: null, pendingCommand: null };

      if (!scope || !command) {
        render();
        return;
      }

      // Resubmit without expectedFingerprint — the user explicitly chose to
      // overwrite regardless of what is currently on disk, so this write is
      // unconditional this time.
      if (scope === "workspace") {
        persistWorkspaceOperation({ type: "updateCommand", command }, "Command saved.");
      } else {
        persistGlobalOperation({ type: "updateCommand", command }, "Command saved.");
      }
    });
  }

  const discardButton = document.getElementById("btn-edit-conflict-discard");
  if (discardButton) {
    discardButton.addEventListener("click", function () {
      editConflictState = { visible: false, currentCommand: null, pendingScope: null, pendingCommand: null };
      // Reload authoritative state from disk — this window's optimistic edit
      // to the command (applied in place by submitEditCommand) is discarded
      // in favor of whatever the other window actually saved.
      vscode.postMessage({ type: "requestState" });
      render();
    });
  }
}

/**
 * Creates the new command from the buffer and persists it.
 * Commands created under the "Current Workspace" pseudo-category are pushed to
 * state.workspaceCommands.commands (no categoryId field) instead of state.data.commands.
 */
function submitAddCommand() {
  const isWsCmd = isCurrentWorkspaceCategory(commandFormBuffer.categoryId);

  const newCommand = {
    id: generateEntityId(),
    title: commandFormBuffer.title,
    description: commandFormBuffer.description,
    command: commandFormBuffer.template,
    ...(isWsCmd ? {} : { categoryId: commandFormBuffer.categoryId }),
    groupId: commandFormBuffer.groupId,
    ...(commandFormBuffer.helpUrl ? { helpUrl: commandFormBuffer.helpUrl } : {}),
    ...(commandFormBuffer.targetShell ? { targetShell: commandFormBuffer.targetShell } : {}),
  };

  const meta = commandFormBuffer.getMeta();
  if (Object.keys(meta).length > 0) {
    newCommand.variableMeta = meta;
  }

  flushScopeDataToState(newCommand.id);
  closeCommandForm(newCommand.id);
  persistCommandVariables(newCommand.id);

  if (isWsCmd) {
    state.workspaceCommands.commands.push(newCommand);
    persistWorkspaceOperation({ type: "addCommand", command: newCommand }, "Command added.");
  } else {
    state.data.commands.push(newCommand);
    persistGlobalOperation({ type: "addCommand", command: newCommand }, "Command added.");
  }
}

/**
 * Applies the buffer to the edited command and persists it.
 * Supports moving a command between the "Current Workspace" pseudo-category and a
 * regular category: when the source changes, the command is removed from its old
 * array and pushed into the new one, and both sides are persisted independently.
 * @param {object} command - The command being edited
 */
function submitEditCommand(command) {
  if (!commandFormBuffer.hasChanged()) {
    closeCommandForm(command.id);
    render();
    return;
  }

  const wasWorkspaceCmd = isWorkspaceCommand(command.id);
  const willBeWorkspaceCmd = isCurrentWorkspaceCategory(commandFormBuffer.categoryId);

  // Fingerprint of the command exactly as it was when this form opened
  // (commandFormBuffer.capture()) — sent along with the save so the extension
  // can detect whether another VS Code window edited this exact command in
  // the meantime and, if so, refuse to silently overwrite that change.
  const expectedFingerprint = computeCommandFingerprint(commandFormBuffer._capturedCommand);

  command.title = commandFormBuffer.title;
  command.description = commandFormBuffer.description;
  command.command = commandFormBuffer.template;
  command.groupId = commandFormBuffer.groupId;

  if (willBeWorkspaceCmd) {
    delete command.categoryId;
  } else {
    command.categoryId = commandFormBuffer.categoryId;
  }

  if (commandFormBuffer.helpUrl) {
    command.helpUrl = commandFormBuffer.helpUrl;
  } else {
    delete command.helpUrl;
  }

  if (commandFormBuffer.targetShell) {
    command.targetShell = commandFormBuffer.targetShell;
  } else {
    delete command.targetShell;
  }

  const meta = commandFormBuffer.getMeta();
  if (Object.keys(meta).length > 0) {
    command.variableMeta = meta;
  } else {
    delete command.variableMeta;
  }

  flushScopeDataToState(command.id);
  closeCommandForm(command.id);
  // Variable values edited in the form are saved in every branch below.
  persistCommandVariables(command.id);

  if (wasWorkspaceCmd === willBeWorkspaceCmd) {
    // No source change — persist to whichever source already holds this command.
    // `command` was mutated in place above (it is the same object reference
    // held in state.data.commands / state.workspaceCommands.commands), so the
    // UI already optimistically reflects this edit. If the extension reports
    // an edit-edit conflict, editConflictState.pendingCommand keeps a copy of
    // this exact edited object so the "Overwrite anyway" choice can resubmit
    // it without the user having to redo any typing.
    editConflictState.pendingScope = willBeWorkspaceCmd ? "workspace" : "global";
    editConflictState.pendingCommand = Object.assign({}, command);

    if (willBeWorkspaceCmd) {
      persistWorkspaceOperation({ type: "updateCommand", command, expectedFingerprint }, "Command saved.");
    } else {
      persistGlobalOperation({ type: "updateCommand", command, expectedFingerprint }, "Command saved.");
    }
    return;
  }

  // Source changed — the extension moves the command between the two files as two
  // surgical operations (delete from source, add to destination) in a single
  // "saveCommandMove" message (see persistCommandMoveThenRender / lib/handlers.js
  // handleSaveCommandMove).
  if (willBeWorkspaceCmd) {
    state.data.commands = (state.data.commands || []).filter(function (c) {
      return c.id !== command.id;
    });
    state.workspaceCommands.commands.push(command);
    // Moving out of a regular category removes it from Global favorites too,
    // since "Current Workspace" commands can never be Global favorites.
    if (state.globalFavorites.includes(command.id)) {
      const newGlobal = state.globalFavorites.filter(function (id) {
        return id !== command.id;
      });
      state.globalFavorites = newGlobal;
      persistFavorites(command.id, { global: false });
    }
    persistCommandMoveThenRender(command, "toWorkspace", "Command moved to Current Workspace.");
  } else {
    state.workspaceCommands.commands = (state.workspaceCommands.commands || []).filter(function (c) {
      return c.id !== command.id;
    });
    state.data.commands.push(command);
    persistCommandMoveThenRender(command, "toGlobal", "Command moved out of Current Workspace.");
  }
}

/**
 * Binds every event of the Command form.
 * @param {string} mode - "add" | "edit"
 */
function bindCommandFormEvents(mode) {
  const isEdit = mode === "edit";
  const command = isEdit ? getEditingCommand() : null;
  const form = document.getElementById("form-command-form");

  if (!form || (isEdit && !command)) {
    return;
  }

  if (isEdit && (commandFormBuffer.mode !== "edit" || commandFormBuffer.commandId !== command.id)) {
    commandFormBuffer.capture(command);
  }

  const titleInput = document.getElementById("command-form-title");
  const descriptionInput = document.getElementById("command-form-description");
  const helpUrlInput = document.getElementById("command-form-help-url");

  if (titleInput) {
    titleInput.addEventListener("input", function () {
      commandFormBuffer.title = titleInput.value;
    });
  }

  if (descriptionInput) {
    descriptionInput.addEventListener("input", function () {
      commandFormBuffer.description = descriptionInput.value;
    });
  }

  if (helpUrlInput) {
    helpUrlInput.addEventListener("input", function () {
      commandFormBuffer.helpUrl = helpUrlInput.value;
    });
  }

  bindCommandFormTemplateInput();
  bindAutoVariablePicker();

  document.querySelectorAll(".command-form-group-tag").forEach(function (tagButton) {
    tagButton.addEventListener("click", function () {
      const groupId = tagButton.dataset.groupId;
      commandFormBuffer.groupId = commandFormBuffer.groupId === groupId ? "" : groupId;
      render();
    });
  });

  if (isEdit) {
    const originalCategoryId = command.categoryId || (isWorkspaceCommand(command.id) ? CURRENT_WORKSPACE_CATEGORY_ID : "");
    bindCustomSelect("command-form-category-wrap", "command-form-category-btn", "command-form-category-menu", function (newCategoryId) {
      commandFormBuffer.categoryId = newCategoryId;
      // Restore the original group when reverting to the original category,
      // otherwise reset it — a group belongs to a single category
      commandFormBuffer.groupId = newCategoryId === originalCategoryId ? command.groupId || "" : "";
      render();
    });
  }

  bindCustomSelect("command-form-shell-wrap", "command-form-shell-btn", "command-form-shell-menu", function (newShell) {
    commandFormBuffer.targetShell = newShell;
    render();
  });

  bindCommandFormVariableBlock();

  const cancelButton = document.getElementById("btn-command-form-cancel");
  if (cancelButton) {
    cancelButton.addEventListener("click", function () {
      closeCommandForm(isEdit ? command.id : null);
      render();
    });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();

    // Read the text fields from the DOM into the buffer
    commandFormBuffer.title = titleInput ? titleInput.value.trim() : "";
    commandFormBuffer.template = document.getElementById("command-form-template") ? document.getElementById("command-form-template").value.trim() : "";
    commandFormBuffer.description = descriptionInput ? descriptionInput.value.trim() : "";
    commandFormBuffer.helpUrl = helpUrlInput ? helpUrlInput.value.trim() : "";

    const validationError = validateCommandForm();
    if (validationError) {
      render();
      if (validationError === "group") {
        pulseCommandFormGroupTags();
      } else if (validationError.startsWith("toggle:")) {
        const toggleInput = document.getElementById(`command-form-var-${validationError.slice("toggle:".length)}`);
        if (toggleInput) {
          toggleInput.focus();
        }
      }
      return;
    }

    pruneOrphanVariables(collectVariables([commandFormBuffer.template]));
    finalizeCommandFormMeta();

    if (isEdit) {
      submitEditCommand(command);
    } else {
      submitAddCommand();
    }
  });
}
