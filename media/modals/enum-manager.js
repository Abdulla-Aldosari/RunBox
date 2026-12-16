/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/modals/enum-manager.js
// Enum Manager modal - opened from the command form (Add and Edit) to manage
// enum variable options (title/value/description triplets).
// Writes through commandFormBuffer.variableMeta.
// Loads after command-form.js.

// ─── Enum Manager Modal ────────────────────────────────────────────────────────

/**
 * Renders the Enum Manager modal for a specific variable.
 */
function renderEnumManagerModal() {
  const s = enumManagerState;
  const values = s.enumValues || [];

  const rowsHtml = values
    .map(function (item, idx) {
      return `
      <tr class="enum-row" data-idx="${idx}">
        <td class="enum-cell-title">${escapeHtml(item.title)}</td>
        <td class="enum-cell-value"><code>${escapeHtml(item.value === RUNBOX_EMPTY_VALUE ? "[EmptyValue]" : item.value)}</code></td>
        <td class="enum-cell-desc">${escapeHtml(item.description)}</td>
        <td class="enum-cell-actions">
          <div>
            <button type="button" class="btn icon-btn small secondary btn-enum-edit d-focus" data-idx="${idx}" data-tooltip="Edit enum value">${icons.edit}</button>
            <button type="button" class="btn icon-btn small danger btn-enum-delete d-focus" data-idx="${idx}" data-tooltip="Delete enum value">${icons.delete}</button>
          </div>
        </td>
      </tr>
          `;
    })
    .join("");

  const isEditEmptyValue = s.editValue === RUNBOX_EMPTY_VALUE;
  const valueInputAttrs = isEditEmptyValue ? `value="[EmptyValue]" readonly data-is-empty-value="true" data-pre-empty-value=""` : `value="${escapeAttr(s.editValue)}"`;

  const editFormHtml = `
    <div class="enum-add-form">
      <h4>${s.editIndex !== null ? "Edit Enum Value" : "Add Enum Value"}</h4>
      <div class="enum-form-grid">
        <label>Title<input id="enum-input-title" class="input" placeholder="e.g. Silent" value="${escapeAttr(s.editTitle)}" autocomplete="off" /></label>
        <label>Value<input id="enum-input-value" class="input enum-manager-value-input" data-variable-name="${escapeAttr(s.varName)}" placeholder="e.g. silent" ${valueInputAttrs} autocomplete="off" /></label>
        <label class="enum-form-desc">Description<input id="enum-input-desc" class="input" placeholder="What this option does..." value="${escapeAttr(s.editDescription)}" autocomplete="off" /></label>
      </div>
      <p class="muted variables-empty-hint"><span class="variables-hint-item" data-tooltip="Set the focused Value field as an empty value"><kbd>${MOD_KEY_LABEL}+Shift+E</kbd> Set empty value</span></p>
      <div class="row justify-content-flex-end">
        <button type="button" class="btn small primary" id="btn-enum-add-confirm" ${!s.editTitle.trim() || !s.editValue.trim() ? "disabled" : ""}>${s.editIndex !== null ? "Update" : "+ Add"}</button>
        ${s.editIndex !== null ? '<button type="button" class="btn small secondary action" id="btn-enum-edit-cancel">Cancel Edit</button>' : ""}
      </div>
    </div>
  `;

  return `
    <div class="modal-overlay" id="enum-manager-overlay" data-dismiss-on-outside-click="false">
      <div class="modal-box enum-manager-box">
        <div class="row between">
          <h3>Enum Values for <code>\${${escapeHtml(s.varName)}}</code></h3>
          <button class="btn-close d-focus" id="btn-enum-manager-close" type="button" aria-label="Close">${icons.cancel}</button>
        </div>
        ${
          values.length > 0
            ? `
        <div class="table-wrap">
          <div class="enum-table-scroll">
            <table class="enum-table">
              <thead><tr>
                <th>Title</th><th>Value</th><th>Description</th><th></th>
              </tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>`
            : `<p class="muted muted-no-margin">No enum values yet. Add one below.</p>`
        }
        ${editFormHtml}
      </div>
    </div>
  `;
}

/**
 * Writes the current enumManagerState.enumValues into commandFormBuffer.variableMeta.
 * The buffer is the single write target for both Add and Edit contexts; the form's
 * Save button is what applies it to the command object.
 * Called after every add, update, or delete action so changes are live.
 */
function flushEnumValuesToTarget() {
  const varName = enumManagerState.varName;
  const enumValues = enumManagerState.enumValues.slice();

  const currentMeta = commandFormBuffer.variableMeta ? JSON.parse(commandFormBuffer.variableMeta) : {};
  if (enumValues.length > 0) {
    currentMeta[varName] = { type: "enum", enumValues };
  } else {
    delete currentMeta[varName];
  }
  commandFormBuffer.variableMeta = JSON.stringify(currentMeta);
}

/**
 * Binds events for the Enum Manager modal.
 */
function bindEnumManagerEvents() {
  // --- Add / Update enum value ---
  const confirmBtn = document.getElementById("btn-enum-add-confirm");
  if (confirmBtn) {
    confirmBtn.addEventListener("click", function () {
      const titleInput = document.getElementById("enum-input-title");
      const valueInput = document.getElementById("enum-input-value");
      const descInput = document.getElementById("enum-input-desc");

      const title = titleInput ? titleInput.value.trim() : "";
      const value = valueInput ? (valueInput.dataset.isEmptyValue === "true" ? RUNBOX_EMPTY_VALUE : valueInput.value.trim()) : "";
      const description = descInput ? descInput.value.trim() : "";

      if (!title || !value) {
        showNotice("Title and Value are required.", icons.exclamationTriangle, "warning");
        return;
      }

      if (enumManagerState.editIndex !== null) {
        enumManagerState.enumValues[enumManagerState.editIndex] = { title, value, description };
        enumManagerState.editIndex = null;
        enumManagerState.editTitle = "";
        enumManagerState.editValue = "";
        enumManagerState.editDescription = "";
      } else {
        enumManagerState.enumValues.push({ title, value, description });
        enumManagerState.editTitle = "";
        enumManagerState.editValue = "";
        enumManagerState.editDescription = "";
      }

      // Immediately apply to target — no separate Save step needed
      flushEnumValuesToTarget();
      render();
    });
  }

  // --- Cancel edit ---
  const cancelEditBtn = document.getElementById("btn-enum-edit-cancel");
  if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", function () {
      enumManagerState.editIndex = null;
      enumManagerState.editTitle = "";
      enumManagerState.editValue = "";
      enumManagerState.editDescription = "";
      render();
    });
  }

  // --- Edit row buttons ---
  document.querySelectorAll(".btn-enum-edit").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const idx = parseInt(btn.dataset.idx, 10);
      const item = enumManagerState.enumValues[idx];
      if (!item) {
        return;
      }
      enumManagerState.editIndex = idx;
      enumManagerState.editTitle = item.title;
      enumManagerState.editValue = item.value;
      enumManagerState.editDescription = item.description;
      render();
    });
  });

  // --- Delete row buttons ---
  document.querySelectorAll(".btn-enum-delete").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const idx = parseInt(btn.dataset.idx, 10);
      enumManagerState.enumValues.splice(idx, 1);
      if (enumManagerState.editIndex === idx) {
        enumManagerState.editIndex = null;
        enumManagerState.editTitle = "";
        enumManagerState.editValue = "";
        enumManagerState.editDescription = "";
      }

      // Immediately apply to target — no separate Save step needed
      flushEnumValuesToTarget();
      render();
    });
  });

  // --- Close button (X) — dismisses the modal, changes already applied live ---
  const closeBtn = document.getElementById("btn-enum-manager-close");
  if (closeBtn) {
    closeBtn.addEventListener("click", function () {
      enumManagerState = {
        visible: false,
        varName: "",
        enumValues: [],
        editIndex: null,
        editTitle: "",
        editValue: "",
        editDescription: "",
      };
      render();
    });
  }

  // --- Live input tracking ---
  const titleInput = document.getElementById("enum-input-title");
  const valueInput = document.getElementById("enum-input-value");
  const descInput = document.getElementById("enum-input-desc");

  function validateEnumForm() {
    const isValid = !!titleInput?.value.trim() && !!valueInput?.value.trim();
    confirmBtn.disabled = !isValid;
    titleInput?.classList.toggle("invalid", !titleInput.value.trim());
    valueInput?.classList.toggle("invalid", !valueInput.value.trim());
  }

  if (titleInput) {
    titleInput.addEventListener("input", function () {
      enumManagerState.editTitle = titleInput.value;
      validateEnumForm();
    });
  }
  if (valueInput) {
    valueInput.addEventListener("input", function () {
      enumManagerState.editValue = valueInput.dataset.isEmptyValue === "true" ? RUNBOX_EMPTY_VALUE : valueInput.value;
      validateEnumForm();
    });
  }
  if (descInput) {
    descInput.addEventListener("input", function () {
      enumManagerState.editDescription = descInput.value;
    });
  }

  // Initial validation
  validateEnumForm();
}
