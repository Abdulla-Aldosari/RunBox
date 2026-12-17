/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/modals/run-confirm.js
// Run Confirmation modal (shell picker + variable entry) and Delete Confirm modal.
// All functions rely on globals from state.js, icons.js, and utils.js.

/**
 * Renders the 3-way variable scope toggle (Local / Off / Global).
 * @param {string} commandId - Written to data-command-id, used only for DOM lookups
 * @param {string} varName
 * @param {string} currentValue - Active scope: "local" | "off" | "global"
 * @param {string} extraClass
 * @param {{ local: object, global: object }} [scopeSource] - Value maps used for the
 *   indicator dots. Defaults to the persisted scope drafts of commandId.
 * @param {boolean} [isWorkspaceCmd] - True when this variable belongs to a "Current
 *   Workspace" command. Global is disabled (but still visible, greyed out) for these,
 *   since the command never leaves this workspace folder — a global value would be
 *   written to a shared file with no way to ever be read back for this command.
 */
function renderToggleSwitch3(commandId, varName, currentValue, extraClass, scopeSource, isWorkspaceCmd) {
  const noWorkspace = !state.workspaceFolder;

  // Check which scopes have stored values — used for the indicator dot
  const localDraft = scopeSource ? scopeSource.local : getCommandLocalDraft(commandId);
  const globalDraft = scopeSource ? scopeSource.global : getCommandGlobalDraft(commandId);
  const hasLocal = localDraft[varName] !== undefined && localDraft[varName] !== "";
  const hasGlobal = globalDraft[varName] !== undefined && globalDraft[varName] !== "";

  const opts = [
    { value: "local", label: "Local", disabled: noWorkspace, hasValue: hasLocal },
    { value: "off", label: "Off", disabled: false, hasValue: false },
    { value: "global", label: "Global", disabled: !!isWorkspaceCmd, hasValue: hasGlobal },
  ];

  const tooltip = isWorkspaceCmd
    ? "Active scope for this variable<br><strong>Local</strong> = use &amp; edit the workspace-local value<br><strong>Global</strong> is disabled for Current Workspace commands (they never leave this project)<br><strong>Off</strong> = session-only value (not saved to disk)"
    : "Active scope for this variable<br><strong>Local</strong> = use &amp; edit the workspace-local value<br><strong>Global</strong> = use &amp; edit the global value<br><strong>Off</strong> = session-only value (not saved to disk)";

  return `
    <div class="toggle-switch-3 ${escapeAttr(extraClass)}" data-command-id="${escapeAttr(commandId)}" data-variable-name="${escapeAttr(varName)}"
         data-tooltip-pos="top"
         data-tooltip="${tooltip}">
      ${opts
        .map(function (opt) {
          return `<button type="button" class="toggle-option-3 d-focus ${currentValue === opt.value ? "active" : ""}" data-value="${opt.value}" ${opt.disabled ? "disabled" : ""}>${opt.label}<span class="scope-value-dot${opt.hasValue ? " has-value" : ""}"></span></button>`;
        })
        .join("")}
    </div>
  `;
}

/**
 * Renders the On/Off switch of a Toggle variable. Shared by the variable input
 * modal and the command form so both show the same control.
 * @param {string} id - element id, referenced by the row's <label for>
 * @param {string} varName
 * @param {boolean} isOn
 * @param {string} extraClass - "variable-modal-toggle" or "variable-form-toggle", used for binding
 * @returns {string} HTML string
 */
function renderVariableToggleSwitch(id, varName, isOn, extraClass) {
  return `
    <button
      type="button"
      class="var-toggle-switch ${escapeAttr(extraClass)} d-focus"
      id="${escapeAttr(id)}"
      role="switch"
      aria-checked="${isOn ? "true" : "false"}"
      aria-label="\${${escapeAttr(varName)}}"
      data-variable-name="${escapeAttr(varName)}"
      data-tooltip="On = insert the value<br>Off = leave the variable out<br>The state is saved in the selected store location"
    >
      <span class="var-toggle-knob"></span>
    </button>
  `;
}

/**
 * Shows a Toggle variable's switch as On or Off and dims its value while Off.
 * @param {Element} switchEl - the .variable-modal-toggle button
 * @param {boolean} isOn
 */
function setVariableToggleSwitch(switchEl, isOn) {
  switchEl.setAttribute("aria-checked", isOn ? "true" : "false");
  const wrap = switchEl.closest(".toggle-var-wrap");
  const valueEl = wrap ? wrap.querySelector(".toggle-var-value") : null;
  if (valueEl) {
    valueEl.classList.toggle("is-off", !isOn);
  }
}

function renderShellSelector() {
  const profiles = (state.terminalProfiles && state.terminalProfiles.profiles) || [];
  if (!profiles.length) {
    return "";
  }

  const selectedShellName = runConfirmState.selectedShellName;
  const options = profiles.map(function (profile) {
    return { value: profile.name, label: profile.name };
  });

  return renderCustomSelect(
    "shell-selector-wrap",
    "shell-selector-btn",
    "shell-selector-menu",
    options,
    selectedShellName,
    "cs-btn-sm", // btnExtraClass
    true // menuUp
  );
}

function renderRunConfirmModal() {
  // Hide run confirm modal while variable input modal is open (returning to run confirm)
  if (!runConfirmState.commandId || (variableInputState.commandId && variableInputState.returnToRunConfirm)) {
    return "";
  }

  const command = findCommandById(runConfirmState.commandId);

  const hasVariables = command ? collectVariables([command.command]).length > 0 : false;

  // While fresh auto variable values are pending, the preview shows the last known
  // values and Run stays disabled, so the command that runs is the one displayed.
  const autoValuesPending = Boolean(command && hasAutoVariables(command.command) && !runConfirmState.autoValues);

  const previewHtml = command ? highlightResolvedHtml(command, runConfirmState.autoValues || undefined) : escapeHtml(runConfirmState.resolvedCommand);

  return `
    <div class="modal-overlay" id="run-confirm-overlay" data-dismiss-on-outside-click="false">
      <div class="modal-box">
        <h3>Do you want to run this command?</h3>
        <pre class="modal-command-preview">${previewHtml}</pre>
        <span class="muted run-cmd-warning">${icons.exclamationTriangle} This command will be executed immediately</span>
        <div class="row justify-content-flex-end f-nowrap">
        ${hasVariables ? `<button class="btn small secondary min-w65" id="btn-confirm-run-variables">Edit Variables</button>` : ""}
          ${renderShellSelector()}
          <button class="btn small success min-w65" id="btn-confirm-run-yes" ${autoValuesPending ? "disabled" : ""}>Run</button>
          <button class="btn small secondary action min-w65" id="btn-confirm-run-no">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function renderVariableInputModal() {
  if (!variableInputState.commandId) {
    return "";
  }

  const vars = variableInputState.missingVariables;
  // Get the command to check variableMeta
  const cmdForMeta = findCommandById(variableInputState.commandId);
  const isWsCmd = isWorkspaceCommand(variableInputState.commandId);

  return `
    <div class="modal-overlay" id="variable-input-overlay" data-dismiss-on-outside-click="false">
      <div class="modal-box">
        <h3>Enter Variable Values</h3>
        <div class="variables-list">
          <div class="variable-row">
            <span></span>
            <span></span>
            <span class="muted vars-store-location" data-tooltip="Active scope for each variable<br><strong>Local</strong> = use workspace-local value<br><strong>Global</strong> = use global value<br><strong>Off</strong> = session-only value (not saved)">Variables store location</span>
          </div>
          ${vars
            .map(function (name) {
              const rememberValue =
                variableInputState.rememberFlags[name] !== undefined ? variableInputState.rememberFlags[name] : getCommandRemember(variableInputState.commandId)[name] || "off";
              // Show the value for the currently selected scope
              const currentValue = variableInputState.inputValues[name] !== undefined ? variableInputState.inputValues[name] : "";
              // A Toggle shows an On/Off switch next to its fixed, read-only value
              const toggleMeta = getToggleMeta(cmdForMeta, name);
              if (toggleMeta) {
                const isOn = currentValue === RUNBOX_TOGGLE_ON;
                const switchId = `variable-modal-toggle-${name}`;
                return `
              <div class="variable-row">
                <label class="variable-name" for="${escapeAttr(switchId)}">\${${escapeHtml(name)}}</label>
                <div class="toggle-var-wrap">
                  ${renderVariableToggleSwitch(switchId, name, isOn, "variable-modal-toggle")}
                  <code class="toggle-var-value${isOn ? "" : " is-off"}">${escapeHtml(toggleMeta.value)}</code>
                </div>
                ${renderToggleSwitch3(variableInputState.commandId, name, rememberValue, "variable-modal-remember-toggle", null, isWsCmd)}
              </div>
            `;
              }

              // Check if this variable has Enum metadata
              const enumMeta = cmdForMeta && cmdForMeta.variableMeta && cmdForMeta.variableMeta[name];
              const isEnum = enumMeta && enumMeta.type === "enum" && enumMeta.enumValues && enumMeta.enumValues.length > 0;
              // Check if current value is one of the enum values
              const isCustomValue =
                isEnum &&
                !enumMeta.enumValues.some(function (ev) {
                  return ev.value === currentValue;
                });

              if (isEnum) {
                const isEnumEmptyValue = currentValue === RUNBOX_EMPTY_VALUE;
                const enumOptions = enumMeta.enumValues
                  .map(function (ev) {
                    var shownValue = ev.value === RUNBOX_EMPTY_VALUE ? "[EmptyValue]" : ev.value;
                    var label;
                    if (String(ev.title).toLowerCase() === String(shownValue).toLowerCase()) {
                      label = ev.title;
                    } else {
                      label = ev.title + " (" + shownValue + ")";
                    }
                    return {
                      value: ev.value,
                      label: label,
                      tooltip: ev.description ? escapeHtml(ev.description) : shownValue ? escapeHtml(shownValue) : undefined,
                      tooltipFooter: ev.description && shownValue ? escapeHtml(shownValue) : undefined,
                    };
                  })
                  .concat([{ value: "__custom__", label: "✏️ Custom value..." }]);
                const enumSelectedVal = isCustomValue ? "__custom__" : currentValue;
                return `
              <div class="variable-row variable-row-enum">
                <label class="variable-name">\${${escapeHtml(name)}}</label>
                <div class="enum-input-wrap" data-variable-name="${escapeAttr(name)}">
                  ${renderCustomSelect(
                    "enum-var-wrap-" + escapeAttr(name),
                    "enum-var-btn-" + escapeAttr(name),
                    "enum-var-menu-" + escapeAttr(name),
                    enumOptions,
                    enumSelectedVal,
                    "cs-btn-sm cs-btn-enum-var", // btnExtraClass
                    false, // menuUp
                    "cs-wrap-full" //
                  )}
                  <input
                    class="input variable-modal-input variable-modal-custom-input${isCustomValue ? "" : " hidden"}"
                    data-variable-name="${escapeAttr(name)}"
                    value="${isEnumEmptyValue ? "[EmptyValue]" : escapeAttr(currentValue)}"
                    placeholder="Enter custom value..."
                    ${isEnumEmptyValue ? 'readonly data-is-empty-value="true"' : ""}
                  />
                </div>
                ${renderToggleSwitch3(variableInputState.commandId, name, rememberValue, "variable-modal-remember-toggle", null, isWsCmd)}
              </div>
            `;
              }

              const isEmptyValue = currentValue === RUNBOX_EMPTY_VALUE;
              return `
              <div class="variable-row">
                <label class="variable-name">\${${escapeHtml(name)}}</label>
                <input
                  class="input variable-modal-input"
                  data-variable-name="${escapeAttr(name)}"
                  value="${isEmptyValue ? "[EmptyValue]" : escapeAttr(currentValue)}"
                  placeholder="Enter value..."
                  ${isEmptyValue ? 'readonly data-is-empty-value="true"' : ""}
                />
                ${renderToggleSwitch3(variableInputState.commandId, name, rememberValue, "variable-modal-remember-toggle", null, isWsCmd)}
              </div>
            `;
            })
            .join("")}
          <div class="variable-row">
            <span></span>
            <p class="muted variables-empty-hint"><span class="variables-hint-item" data-tooltip="Set the focused variable as an empty value"><kbd>${MOD_KEY_LABEL}+Shift+E</kbd> Set empty value</span><span class="variables-hint-item" data-tooltip="Pick a file path for the focused variable"><kbd>${MOD_KEY_LABEL}+Shift+O</kbd> Pick a file</span></p>
            <span></span>
          </div>
        </div>
        <div class="row justify-content-flex-end mt-20">
        <span class="muted mr-auto">Enter the values before using them</span>
          <button class="btn small primary min-w65" id="btn-variable-input-confirm">Confirm</button>
          <button class="btn small secondary action min-w65" id="btn-variable-input-cancel">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function renderDeleteConfirmModal() {
  if (!deleteConfirmState.type) {
    return "";
  }

  var heading = "";
  var detailHtml = "";
  var confirmLabel = "Delete";
  var confirmClass = "btn small danger min-w65";

  if (deleteConfirmState.type === "clearRecent") {
    heading = "Clear Recent History?";
    confirmLabel = "Clear";
    detailHtml = `<p class="modal-description">${escapeHtml(deleteConfirmState.title || "This action cannot be undone.")}</p>`;
  } else if (deleteConfirmState.type === "command") {
    heading = `Do you want to delete this command?`;
    detailHtml = `
      <p class="delete-confirm-command-name">${escapeHtml(deleteConfirmState.title)}</p>
      <pre class="modal-command-preview">${highlightTemplateHtml(deleteConfirmState.template)}</pre>
    `;
  } else {
    heading = `Do you want to delete this ${escapeHtml(deleteConfirmState.type)}?`;
    detailHtml = `<p class="modal-description">${escapeHtml(deleteConfirmState.title || "This action cannot be undone.")}</p>`;
  }

  return `
    <div class="modal-overlay" id="delete-confirm-overlay" data-dismiss-on-outside-click="false">
      <div class="modal-box">
        <h3>${heading}</h3>
        ${detailHtml}
        <div class="row justify-content-flex-end">
          <button class="${confirmClass}" id="btn-confirm-delete-yes">${confirmLabel}</button>
          <button class="btn small secondary action min-w65" id="btn-confirm-delete-no">Cancel</button>
        </div>
      </div>
    </div>
  `;
}
