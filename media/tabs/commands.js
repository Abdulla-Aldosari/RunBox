/*-------------------------------------------------
 * RunBox — VS Code Extension
 * Copyright (c) 2026 Abdulla Aldosari
 * Licensed under the MIT License.
 * See LICENSE in the project root for details.
 *-------------------------------------------------*/

// media/tabs/commands.js
// "Commands" tab — category/group filtering, command card list, column visibility, sorting mode.
// Also contains all command action buttons binding, delete confirm, and drag-and-drop.
// Loads after recent.js.

function renderCommandsTab(selectedCategory) {
  const groups = getSelectedCategoryGroups();
  const commands = getVisibleCommands();

  if (!selectedCategory) {
    return `
      <section class="card">
        <p>Add a category first in Categories &amp; Groups tab.</p>
      </section>
    `;
  }

  return `
    <section class="card${commands.length ? " table-card" : ""}">
      
      <div class="row align-items-center commands-toolbar">
        <h2 class="pb-5">Commands Browser</h2>
        ${renderCustomCategorySelect()}
        <button class="btn small secondary ml-auto${uiState.sortingMode ? " sort-btn-active" : ""}" id="btn-toggle-sort" aria-label="${uiState.sortingMode ? "Done Sorting" : "Sort"}" data-tooltip="${uiState.sortingMode ? "Click to exit sort mode" : "Drag to reorder commands"}">${icons.sort} <span class="btn-label">${uiState.sortingMode ? "Done Sorting" : "Sort"}</span></button>
        ${renderColumnToggleDropdown()}
        <button class="btn small secondary ai-create-btn" id="btn-add-with-ai" aria-label="Add with AI" data-tooltip="${uiState.selectedGroupId === "all" ? "Select a specific group first" : "Generate a command using AI"}" ${uiState.selectedGroupId === "all" || uiState.sortingMode ? "disabled" : ""}>${icons.sparkles} <span class="btn-label">Add with AI</span></button>
        <button class="btn small secondary" id="btn-add-new-command" aria-label="Add New Command" data-tooltip="Add a new command" ${uiState.sortingMode ? "disabled" : ""}>${icons.add} <span class="btn-label">Add New Command</span></button>
      </div>
      <div class="group-tags-row${uiState.sortingMode ? " sort-disabled-wrap" : ""}">
        <span class="groups-label">Groups:</span>
        <button class="tag d-focus group-filter-tag ${uiState.selectedGroupId === "all" ? "active" : ""}" data-group-id="all">All</button>
        ${groups
          .map(function (group) {
            return `<button class="tag d-focus group-filter-tag ${uiState.selectedGroupId === group.id ? "active" : ""}" data-group-id="${escapeAttr(group.id)}">${escapeHtml(group.title)}</button>`;
          })
          .join("")}
        <button class="tag d-focus group-add-tag" id="btn-quick-add-group" data-tooltip="Add a new group to this category">${icons.add}</button>
      </div>
      <div class="table-panel">
        ${renderCommandsTable(commands, groups)}
      </div>
    </section>
    ${renderCategoriesModal()}
  `;
}

function renderCustomCategorySelect() {
  const categories = state.data.categories || [];
  const options = categories.map(function (cat) {
    return { value: cat.id, label: cat.title };
  });

  // "Current Workspace" is always the first option whenever a workspace folder is open,
  // regardless of category order — it lives outside state.data.categories entirely.
  if (state.workspaceFolder) {
    options.unshift({
      value: CURRENT_WORKSPACE_CATEGORY_ID,
      label: "Current Workspace",
      itemClass: "cs-item-current-workspace",
    });
  }

  return renderCustomSelect(
    "custom-category-select",
    "cs-btn-toggle",
    "cs-menu",
    options,
    uiState.selectedCategoryId,
    "", // btnExtraClass
    false, // menuUp
    uiState.sortingMode ? "sort-disabled-wrap" : ""
  );
}

function renderColumnToggleDropdown() {
  const columns = [
    { key: "description", label: "Description" },
    { key: "groups", label: "Groups" },
  ];

  const actionButtons = [
    { key: "favorite", label: "Favorite" },
    { key: "insert", label: "Insert" },
    { key: "copy", label: "Copy" },
    { key: "explain", label: "Explain" },
  ];

  function renderToggleItems(list, group, visibility) {
    return list
      .map(function (col) {
        const checked = visibility[col.key];
        return `
      <label class="col-toggle-item">
        <input type="checkbox" class="col-toggle-checkbox" data-col-group="${group}" data-col-key="${escapeAttr(col.key)}" ${checked ? "checked" : ""} />
        <span class="col-toggle-label">${escapeHtml(col.label)}</span>
      </label>
    `;
      })
      .join("");
  }

  const items = `
    ${renderToggleItems(columns, "column", uiState.columnVisibility)}
    <div class="col-toggle-header col-toggle-subheader">Action Buttons</div>
    ${renderToggleItems(actionButtons, "action", uiState.actionButtonsVisibility)}
  `;

  return `
    <div class="cs-wrap${uiState.sortingMode ? " sort-disabled-wrap" : ""}" id="col-toggle-wrap">
      <button class="cs-btn cs-btn-col-toggle" type="button" aria-haspopup="menu" aria-expanded="false" id="col-toggle-btn" aria-label="Show/Hide Columns" data-tooltip="Show/Hide Columns">
        ${icons.column}
        <span class="cs-btn-label col-toggle-btn-label">Columns</span>
        ${icons.chevron}
      </button>
      <div class="cs-menu col-toggle-menu" id="col-toggle-menu" hidden>
        <div class="col-toggle-header">Show/Hide Columns</div>
        ${items}
      </div>
    </div>
  `;
}

function renderCommandsTable(commands, groups) {
  if (!commands.length) {
    return "<p>No commands found for this filter.</p>";
  }

  const isSorting = uiState.sortingMode;

  const tableClasses = [
    "cmds-table commands-table main-table",
    !uiState.columnVisibility.description ? "hide-description" : "",
    !uiState.columnVisibility.groups ? "hide-groups" : "",
    isSorting ? "sorting-mode" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return `
    <div class="table-wrap table-scroll" tabindex="0" role="region" aria-label="Commands">
      <table class="${tableClasses}" id="commands-sortable-table">
        <thead>
          <tr>
            ${isSorting ? '<th class="main-t-drag-handle-column"></th>' : ""}
            <th class="main-t-title-column">Title</th>
            <th class="main-t-description-column">Description</th>
            <th class="main-t-template-column">Template</th>
            <th class="main-t-groups-column">Groups</th>
            ${!isSorting ? '<th class="main-t-action-column">Actions</th>' : ""}
          </tr>
        </thead>
        <tbody>
          ${commands
            .map(function (command) {
              const titleHtml = command.helpUrl
                ? `<a class="cmd-title-link" data-url="${escapeAttr(command.helpUrl)}" data-tooltip="Open documentation">${escapeHtml(command.title)}</a>`
                : `<strong>${escapeHtml(command.title)}</strong>`;
              var _rowClass = !uiState.sortingMode && command.id === uiState.commandsSelectedCommandRowId ? ' class="selected-command-row"' : "";
              return `
              <tr data-command-id="${escapeAttr(command.id)}"${_rowClass} draggable="${isSorting ? "true" : "false"}">
                ${isSorting ? `<td class="main-t-drag-handle-column drag-handle-cell"><span class="drag-handle" data-tooltip="Drag to reorder">${icons.dragHandle}</span></td>` : ""}
                <td class="main-t-title-column">${titleHtml}<br><span class="muted">${escapeHtml(command.id)}</span></td>
                <td class="main-t-description-column">${escapeHtml(command.description || "-")}</td>
                <td class="main-t-template-column"><pre class="template-cell">${highlightTemplateHtml(command.command)}</pre></td>
                <td class="main-t-groups-column">${escapeHtml(resolveGroupTitle(command.groupId || "", groups))}</td>
                ${
                  !isSorting
                    ? `<td class="main-t-action-column">
                ${renderActionsCell(command, { showDelete: true, showEdit: true, showGoto: false, favoriteStyle: "favorite" })}
                </td>`
                    : ""
                }
              </tr>
            `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

/**
 * Reads the current DOM row order and syncs it back to state.data.commands
 * (or state.workspaceCommands.commands when viewing "Current Workspace"),
 * then persists. Called after live DOM reordering completes (on dragend).
 */
function syncCommandOrderFromDOM(tbody) {
  var rows = tbody.querySelectorAll("tr[data-command-id]");
  if (!rows.length) {
    return;
  }

  var isCurrentWorkspace = isCurrentWorkspaceCategory(uiState.selectedCategoryId);

  // New order of visible command IDs only (as they appear in the DOM right now).
  // The extension applies this ordering to the freshest on-disk copy of the
  // full command list (read-modify-write) — commands not present here (outside
  // the current filter, or added by another window) keep their existing
  // position untouched. See applyWorkspaceCommandsOperation()/
  // applyCommandsDataOperation() "reorderCommands" in lib/storage.js.
  var orderedIds = [];
  rows.forEach(function (row) {
    orderedIds.push(row.dataset.commandId);
  });

  if (isCurrentWorkspace) {
    persistWorkspaceOperation({ type: "reorderCommands", orderedIds: orderedIds }, "Order saved.");
  } else {
    persistGlobalOperation({ type: "reorderCommands", orderedIds: orderedIds }, "Order saved.");
  }
}

/**
 * Binds live-reorder Drag & Drop on the sortable commands table.
 * Rows are physically moved in the DOM during dragover — no drop indicator line.
 * Supports auto-scroll when dragging near the top/bottom edges of the table's
 * scroll area (`.table-scroll`).
 */
function bindDragAndDrop() {
  var table = document.getElementById("commands-sortable-table");
  if (!table) {
    return;
  }

  var draggedRow = null;
  var draggedId = null;
  var lastTargetId = null;
  var autoScrollTimer = null;
  var lastDragY = 0;
  var SCROLL_ZONE = 80;
  var SCROLL_SPEED = 12;

  // The rows scroll inside the table's own scroll area, not the page.
  var scroller = table.closest(".table-scroll");
  var thead = table.querySelector("thead");
  var tbody = table.querySelector("tbody");
  if (!tbody || !scroller) {
    return;
  }

  // Tracked on the whole document so the pointer position stays current even
  // while it hovers the sticky header or leaves the scroll area entirely.
  function trackDragY(e) {
    lastDragY = e.clientY;
  }

  function stopAutoScroll() {
    if (autoScrollTimer) {
      cancelAnimationFrame(autoScrollTimer);
      autoScrollTimer = null;
    }
    document.removeEventListener("dragover", trackDragY);
  }

  function startAutoScroll() {
    stopAutoScroll();
    document.addEventListener("dragover", trackDragY);
    function frame() {
      var rect = scroller.getBoundingClientRect();
      var viewportTop = rect.top + scroller.clientTop;
      // The sticky header covers the top of the scroll area, so the upper edge
      // zone starts below it.
      var areaTop = viewportTop + (thead ? thead.offsetHeight : 0);
      var areaBottom = viewportTop + scroller.clientHeight;
      var delta = computeEdgeScrollDelta(lastDragY, areaTop, areaBottom, SCROLL_ZONE, SCROLL_SPEED);
      if (delta !== 0) {
        scroller.scrollTop += delta;
      }
      autoScrollTimer = requestAnimationFrame(frame);
    }
    autoScrollTimer = requestAnimationFrame(frame);
  }

  // dragstart
  table.querySelectorAll('tr[draggable="true"]').forEach(function (row) {
    row.addEventListener("dragstart", function (e) {
      draggedRow = row;
      draggedId = row.dataset.commandId;
      lastTargetId = null;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggedId);
      // Seed the pointer position so the first auto-scroll frame does not read a
      // stale value (0 would sit above the scroll area and scroll it upward).
      lastDragY = e.clientY;
      // Delay so the ghost image captures the row before opacity drops
      setTimeout(function () {
        row.classList.add("row-dragging");
      }, 0);
      startAutoScroll();
    });

    // dragend — sync DOM order to state and persist
    row.addEventListener("dragend", function () {
      row.classList.remove("row-dragging");
      stopAutoScroll();
      if (draggedRow) {
        syncCommandOrderFromDOM(tbody);
      }
      draggedRow = null;
      draggedId = null;
      lastTargetId = null;
    });
  });

  // dragover — live DOM reorder
  tbody.addEventListener("dragover", function (e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";

    if (!draggedRow) {
      return;
    }

    var targetRow = e.target.closest("tr[data-command-id]");
    if (!targetRow || targetRow === draggedRow) {
      return;
    }

    var targetId = targetRow.dataset.commandId;

    // Determine: insert before or after target based on mouse Y
    var rect = targetRow.getBoundingClientRect();
    var midY = rect.top + rect.height / 2;
    var insertBefore = e.clientY < midY;

    // Build a positional key to avoid redundant DOM moves
    var posKey = targetId + (insertBefore ? "-before" : "-after");
    if (posKey === lastTargetId) {
      return;
    }
    lastTargetId = posKey;

    // Move the dragged row in the DOM immediately
    if (insertBefore) {
      tbody.insertBefore(draggedRow, targetRow);
    } else {
      var nextSibling = targetRow.nextElementSibling;
      if (nextSibling) {
        tbody.insertBefore(draggedRow, nextSibling);
      } else {
        tbody.appendChild(draggedRow);
      }
    }
  });

  // drop — just prevent default; dragend handles the persist
  tbody.addEventListener("drop", function (e) {
    e.preventDefault();
  });
}

// ESC exits sort mode. Registered once at load time: render() rebuilds the tab on
// every state change, so a listener added per render would pile up on document.
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && uiState.sortingMode) {
    uiState.sortingMode = false;
    render();
  }
});

function bindCommandsTabEvents() {
  // --- Custom category select ---
  bindCustomSelect("custom-category-select", "cs-btn-toggle", "cs-menu", function (value) {
    setSelectedCategory(value);
    uiState.selectedGroupId = "all";
    saveUiPreference("selectedGroupId", "all");
    render();
  });

  document.querySelectorAll(".group-filter-tag").forEach(function (tagButton) {
    tagButton.addEventListener("click", function () {
      uiState.selectedGroupId = tagButton.dataset.groupId;
      saveUiPreference("selectedGroupId", uiState.selectedGroupId);
      // Exit sort mode when switching groups
      if (uiState.sortingMode) {
        uiState.sortingMode = false;
      }
      render();
    });
  });

  // --- Quick Add Group Button (same modal as Categories & Groups tab) ---
  var quickAddGroupBtn = document.getElementById("btn-quick-add-group");
  if (quickAddGroupBtn) {
    quickAddGroupBtn.addEventListener("click", function () {
      categoriesModalState = { visible: true, mode: "add-group", value: "" };
      render();
      var input = document.getElementById("manage-modal-input");
      if (input) {
        input.focus();
      }
    });
  }
  bindCategoriesModalEvents();

  // --- Add New Command Button ---
  var addNewCommandBtn = document.getElementById("btn-add-new-command");
  if (addNewCommandBtn) {
    addNewCommandBtn.addEventListener("click", function () {
      commandFormBuffer.captureNew(getSelectedCategory(), uiState.selectedGroupId && uiState.selectedGroupId !== "all" ? uiState.selectedGroupId : "");
      uiState.activeTab = "add";
      render();
    });
  }

  // --- Sort Toggle Button ---
  var sortBtn = document.getElementById("btn-toggle-sort");
  if (sortBtn) {
    sortBtn.addEventListener("click", function () {
      uiState.sortingMode = !uiState.sortingMode;
      render();
    });
  }

  // --- Bind Drag & Drop if sorting mode is active ---
  if (uiState.sortingMode) {
    bindDragAndDrop();
  }

  // --- Column Toggle Dropdown ---
  const colToggleWrap = document.getElementById("col-toggle-wrap");
  const colToggleBtn = document.getElementById("col-toggle-btn");
  const colToggleMenu = document.getElementById("col-toggle-menu");

  if (colToggleBtn && colToggleMenu) {
    function closeColMenu() {
      if (!colToggleMenu.hidden) {
        colToggleMenu.hidden = true;
        colToggleBtn.setAttribute("aria-expanded", "false");
      }
      document.removeEventListener("pointerdown", onColPointerDown, true);
    }

    function onColPointerDown(e) {
      if (colToggleWrap && !colToggleWrap.contains(e.target)) {
        closeColMenu();
      }
    }

    colToggleBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      const isOpen = !colToggleMenu.hidden;
      if (isOpen) {
        closeColMenu();
      } else {
        colToggleMenu.hidden = false;
        colToggleBtn.setAttribute("aria-expanded", "true");
        document.addEventListener("pointerdown", onColPointerDown, true);
      }
    });

    // Checkbox change → update state + re-render table only (keep menu open)
    colToggleMenu.querySelectorAll(".col-toggle-checkbox").forEach(function (checkbox) {
      checkbox.addEventListener("change", function (e) {
        // Stop propagation so the pointerdown outside-click doesn't fire and close the menu
        e.stopPropagation();
        const colKey = checkbox.dataset.colKey;
        const isActionGroup = checkbox.dataset.colGroup === "action";
        const target = isActionGroup ? uiState.actionButtonsVisibility : uiState.columnVisibility;
        const storageKey = isActionGroup ? "actionButtonsVisibility" : "columnVisibility";
        if (colKey && Object.prototype.hasOwnProperty.call(target, colKey)) {
          target[colKey] = checkbox.checked;
          // Persist to localStorage
          try {
            localStorage.setItem(storageKey, JSON.stringify(target));
          } catch {}
          // Re-render just the table panel without closing the menu
          const tablePanel = document.querySelector(".table-panel");
          if (tablePanel) {
            const groups = getSelectedCategoryGroups();
            const commands = getVisibleCommands();
            const tableScrollSnapshot = captureTableScroll();
            tablePanel.innerHTML = renderCommandsTable(commands, groups);
            restoreTableScroll(tableScrollSnapshot);
            // The new rows need every per-row binding that render() normally applies
            bindCommandActionButtons();
            bindRowSelectionEvents();
            bindCmdTitleLinks();
          }
        }
      });
    });
  }
}

function performCommandAction(commandId, action, forceShowVariables) {
  const command = findCommandById(commandId);

  if (!command) {
    return;
  }

  const allVars = collectVariables([command.command]);
  const hasVariables = allVars.length > 0;

  // If CTRL is held and the command has variables → force open the variable input modal
  if (forceShowVariables && hasVariables) {
    const rememberMap = getCommandRemember(commandId);
    const inputValues = {};
    const rememberFlags = {};
    const localScopeBuffer = {};
    const globalScopeBuffer = {};
    const sessionScopeBuffer = {};
    allVars.forEach(function (name) {
      const pref = rememberMap[name] || "off";
      var lv = getCommandLocalDraft(commandId)[name];
      var gv = getCommandGlobalDraft(commandId)[name];
      var sv = getCommandSessionDraft(commandId)[name];
      localScopeBuffer[name] = lv !== undefined ? lv : "";
      globalScopeBuffer[name] = gv !== undefined ? gv : "";
      sessionScopeBuffer[name] = sv !== undefined ? sv : "";
      rememberFlags[name] = pref;
      inputValues[name] = pref === "local" ? localScopeBuffer[name] : pref === "global" ? globalScopeBuffer[name] : sessionScopeBuffer[name];
    });
    variableInputState = {
      commandId,
      action,
      missingVariables: allVars,
      inputValues,
      rememberFlags,
      localScopeBuffer,
      globalScopeBuffer,
      sessionScopeBuffer,
      returnToRunConfirm: false,
    };
    render();
    return;
  }

  // Default behavior: open modal only if there are missing variables
  const missing = getMissingVariables(command);

  if (missing.length > 0) {
    const rememberMap = getCommandRemember(commandId);
    const inputValues = {};
    const rememberFlags = {};
    const localScopeBuffer = {};
    const globalScopeBuffer = {};
    const sessionScopeBuffer = {};
    allVars.forEach(function (name) {
      const pref = rememberMap[name] || "off";
      var lv = getCommandLocalDraft(commandId)[name];
      var gv = getCommandGlobalDraft(commandId)[name];
      var sv = getCommandSessionDraft(commandId)[name];
      localScopeBuffer[name] = lv !== undefined ? lv : "";
      globalScopeBuffer[name] = gv !== undefined ? gv : "";
      sessionScopeBuffer[name] = sv !== undefined ? sv : "";
      rememberFlags[name] = pref;
      inputValues[name] = pref === "local" ? localScopeBuffer[name] : pref === "global" ? globalScopeBuffer[name] : sessionScopeBuffer[name];
    });
    variableInputState = {
      commandId,
      action,
      missingVariables: allVars,
      inputValues,
      rememberFlags,
      localScopeBuffer,
      globalScopeBuffer,
      sessionScopeBuffer,
      returnToRunConfirm: false,
    };
    render();
    return;
  }

  dispatchCommandAction(commandId, action);
}

/**
 * Sends a command action to the extension.
 * @param {string} commandId
 * @param {"run"|"use"|"copy"} action
 * @param {string|null} [shellPath]
 * @param {string|null} [shellName]
 * @param {string|null} [activeFsPath]
 * @param {Object<string, string>|null} [autoValues] - auto variable values shown in the
 *   Run Confirm modal; when omitted, ${@name} tokens are resolved by the extension at
 *   execution time
 */
function dispatchCommandAction(commandId, action, shellPath, shellName, activeFsPath, autoValues) {
  const command = findCommandById(commandId);

  if (!command) {
    return;
  }

  const resolved = resolveCommandTemplate(command, autoValues || undefined);

  vscode.postMessage({
    type: "performAction",
    payload: {
      action,
      commandId,
      resolvedCommand: resolved,
      ...(shellPath ? { shellPath } : {}),
      ...(shellName ? { shellName } : {}),
      ...(activeFsPath ? { activeFsPath } : {}),
    },
  });
}

function bindCommandActionButtons() {
  document.querySelectorAll(".btn-run").forEach(function (button) {
    button.addEventListener("click", function () {
      const commandId = button.dataset.commandId;
      const command = findCommandById(commandId);

      if (!command) {
        return;
      }

      const missing = getMissingVariables(command);

      if (missing.length > 0) {
        const allVars = collectVariables([command.command]);
        const rememberMap = getCommandRemember(commandId);
        const inputValues = {};
        const rememberFlags = {};
        const localScopeBuffer = {};
        const globalScopeBuffer = {};
        const sessionScopeBuffer = {};
        allVars.forEach(function (name) {
          const pref = rememberMap[name] || "off";
          var lv = getCommandLocalDraft(commandId)[name];
          var gv = getCommandGlobalDraft(commandId)[name];
          var sv = getCommandSessionDraft(commandId)[name];
          localScopeBuffer[name] = lv !== undefined ? lv : "";
          globalScopeBuffer[name] = gv !== undefined ? gv : "";
          sessionScopeBuffer[name] = sv !== undefined ? sv : "";
          rememberFlags[name] = pref;
          inputValues[name] = pref === "local" ? localScopeBuffer[name] : pref === "global" ? globalScopeBuffer[name] : sessionScopeBuffer[name];
        });
        variableInputState = {
          commandId,
          action: "run",
          missingVariables: allVars,
          inputValues,
          rememberFlags,
          localScopeBuffer,
          globalScopeBuffer,
          sessionScopeBuffer,
          returnToRunConfirm: false,
        };
        render();
        return;
      }

      const runShell = resolveRunShell(command);
      runConfirmState = {
        commandId,
        resolvedCommand: resolveCommandTemplate(command),
        selectedShellPath: runShell.shellPath,
        selectedShellName: runShell.shellName,
        autoRequestId: null,
        autoValues: null,
      };
      requestRunConfirmAutoValues();

      render();
    });
  });

  document.querySelectorAll(".btn-use").forEach(function (button) {
    button.addEventListener("click", function (e) {
      performCommandAction(button.dataset.commandId, "use", isModKeyPressed(e));
    });
  });

  document.querySelectorAll(".btn-copy").forEach(function (button) {
    button.addEventListener("click", function () {
      performCommandAction(button.dataset.commandId, "copy");
    });
  });

  document.querySelectorAll(".btn-edit").forEach(function (button) {
    button.addEventListener("click", function () {
      const commandId = button.dataset.commandId;
      const command = findCommandById(commandId);

      // Save the tab we came from so we can return to it
      uiState.editSourceTab = uiState.activeTab;
      uiState.editingCommandId = commandId;

      // renderCommandForm / bindCommandFormEvents re-capture on their own when the
      // buffer does not already hold this command
      if (command) {
        commandFormBuffer.capture(command);
      }

      // Do NOT change activeTab — keep it as-is, tabs will show no active selection
      render();
    });
  });

  document.querySelectorAll(".btn-delete-command").forEach(function (button) {
    button.addEventListener("click", function () {
      const commandId = button.dataset.commandId;
      const command = findCommandById(commandId);

      deleteConfirmState = {
        type: "command",
        id: commandId,
        title: command ? command.title : commandId,
        template: command ? command.command : "",
      };
      render();
    });
  });

  // --- Explain command with AI ---
  document.querySelectorAll(".btn-explain").forEach(function (button) {
    button.addEventListener("click", function (e) {
      var command = button.dataset.command || "";
      if (!command) {
        return;
      }
      if (isModKeyPressed(e)) {
        openAiExplainLanguageModal(command);
        return;
      }
      openAiExplainModal(command);
    });
  });

  // --- Go to command in Commands tab (from Recent and Favorites tabs) ---
  document.querySelectorAll(".btn-goto-command").forEach(function (button) {
    button.addEventListener("click", function () {
      const commandId = button.dataset.commandId;
      const command = findCommandById(commandId);
      if (!command) {
        return;
      }
      const targetCategoryId = command.categoryId || (isWorkspaceCommand(commandId) ? CURRENT_WORKSPACE_CATEGORY_ID : "");
      if (targetCategoryId) {
        uiState.selectedCategoryId = targetCategoryId;
        saveUiPreference("selectedCategoryId", targetCategoryId);
      }
      uiState.selectedGroupId = "all";
      uiState.activeTab = "commands";
      uiState.pendingScrollCommandId = commandId;
      saveUiPreference("selectedTab", "commands");
      saveUiPreference("selectedGroupId", "all");
      render();
    });
  });

  // --- Add to Favorites buttons (in Commands and Recent tabs) ---
  document.querySelectorAll(".btn-add-favorite").forEach(function (button) {
    // ── Left-click ────────────────────────────────────────────────────────────
    button.addEventListener("click", function (e) {
      const commandId = button.dataset.commandId;
      const ctrlOrMeta = isModKeyPressed(e);
      const shift = e.shiftKey;
      const hasWorkspace = !!state.workspaceFolder;
      // "Current Workspace" commands never leave this workspace folder — Global
      // favorites are meaningless for them, so Global shortcuts are ignored.
      const isWsCmd = isWorkspaceCommand(commandId);

      if (ctrlOrMeta && shift) {
        // Ctrl+Shift+Click → Add to Both
        if (isWsCmd) {
          if (!hasWorkspace) {
            return;
          }
          const newLocal = state.localFavorites.includes(commandId) ? state.localFavorites : state.localFavorites.concat([commandId]);
          state.localFavorites = newLocal;
          persistFavorites(commandId, { local: true });
          showNotice("Added to Local Favorites.", icons.heartPlus, "success");
          render();
          return;
        }
        const newGlobal = state.globalFavorites.includes(commandId) ? state.globalFavorites : state.globalFavorites.concat([commandId]);
        const newLocal = hasWorkspace ? (state.localFavorites.includes(commandId) ? state.localFavorites : state.localFavorites.concat([commandId])) : state.localFavorites;
        state.globalFavorites = newGlobal;
        state.localFavorites = newLocal;
        persistFavorites(commandId, hasWorkspace ? { global: true, local: true } : { global: true });
        showNotice(hasWorkspace ? "Added to Global & Local Favorites." : "Added to Global Favorites. (No workspace for local)", icons.heartPlus, "success");
        render();
      } else if (ctrlOrMeta) {
        // Ctrl+Click → Add to Global (ignored for "Current Workspace" commands)
        if (isWsCmd) {
          return;
        }
        const newGlobal = state.globalFavorites.includes(commandId) ? state.globalFavorites : state.globalFavorites.concat([commandId]);
        state.globalFavorites = newGlobal;
        persistFavorites(commandId, { global: true });
        showNotice("Added to Global Favorites.", icons.heartPlus, "success");
        render();
      } else if (shift) {
        // Shift+Click → Add to Local (requires workspace)
        if (!hasWorkspace) {
          showNotice("Local favorites require an open workspace.", icons.exclamationTriangle, "warning");
          paintNotice();
          return;
        }
        const newLocal = state.localFavorites.includes(commandId) ? state.localFavorites : state.localFavorites.concat([commandId]);
        state.localFavorites = newLocal;
        persistFavorites(commandId, { local: true });
        showNotice("Added to Local Favorites.", icons.heartPlus, "success");
        render();
      } else {
        // Plain click → Open unified manage modal
        favoriteModalState = {
          visible: true,
          commandId,
          selectedLocal: state.localFavorites.includes(commandId),
          selectedGlobal: state.globalFavorites.includes(commandId),
        };
        render();
      }
    });

    // ── Right-click (contextmenu) — modifier key required ─────────────────────
    button.addEventListener("contextmenu", function (e) {
      const ctrlOrMeta = isModKeyPressed(e);
      const shift = e.shiftKey;

      // Only intercept when a modifier is held; otherwise let global handler handle it
      if (!ctrlOrMeta && !shift) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const commandId = button.dataset.commandId;
      const hasWorkspace = !!state.workspaceFolder;
      // "Current Workspace" commands can never be in Global favorites — Global
      // removal shortcuts have nothing to do for them, so they are ignored.
      const isWsCmd = isWorkspaceCommand(commandId);

      if (ctrlOrMeta && shift) {
        // Ctrl+Shift+Right → Remove from Both
        if (isWsCmd) {
          if (state.localFavorites.includes(commandId)) {
            const newLocal = state.localFavorites.filter(function (id) {
              return id !== commandId;
            });
            state.localFavorites = newLocal;
            persistFavorites(commandId, { local: false });
            showNotice("Removed from Local Favorites.", icons.heartMinus, "info");
            render();
          }
          return;
        }
        const newGlobal = state.globalFavorites.filter(function (id) {
          return id !== commandId;
        });
        const newLocal = state.localFavorites.filter(function (id) {
          return id !== commandId;
        });
        state.globalFavorites = newGlobal;
        state.localFavorites = newLocal;
        persistFavorites(commandId, { global: false, local: false });
        showNotice("Removed from Global & Local Favorites.", icons.heartMinus, "info");
        render();
      } else if (ctrlOrMeta) {
        // Ctrl+Right → Remove from Global (ignored for "Current Workspace" commands)
        if (isWsCmd) {
          return;
        }
        if (state.globalFavorites.includes(commandId)) {
          const newGlobal = state.globalFavorites.filter(function (id) {
            return id !== commandId;
          });
          state.globalFavorites = newGlobal;
          persistFavorites(commandId, { global: false });
          showNotice("Removed from Global Favorites.", icons.heartMinus, "info");
          render();
        }
      } else if (shift) {
        // Shift+Right → Remove from Local (requires workspace)
        if (!hasWorkspace) {
          showNotice("Local favorites require an open workspace.", icons.exclamationTriangle, "warning");
          paintNotice();
          return;
        }
        if (state.localFavorites.includes(commandId)) {
          const newLocal = state.localFavorites.filter(function (id) {
            return id !== commandId;
          });
          state.localFavorites = newLocal;
          persistFavorites(commandId, { local: false });
          showNotice("Removed from Local Favorites.", icons.heartMinus, "info");
          render();
        }
      }
    });
  });

  // Bind favorite modal events if modal is visible (from Commands/Recent tab)
  if (favoriteModalState.visible) {
    bindFavoriteModalEvents();
  }

  const confirmRunYesButton = document.getElementById("btn-confirm-run-yes");
  const confirmRunNoButton = document.getElementById("btn-confirm-run-no");
  const confirmRunVariablesButton = document.getElementById("btn-confirm-run-variables");

  // --- Shell selector dropdown ---
  bindCustomSelect("shell-selector-wrap", "shell-selector-btn", "shell-selector-menu", function (shellName) {
    const profiles = (state.terminalProfiles && state.terminalProfiles.profiles) || [];
    const profile = profiles.find(function (p) {
      return p.name === shellName;
    });
    runConfirmState.selectedShellName = shellName || null;
    runConfirmState.selectedShellPath = profile ? profile.shellPath : null;
    render();
  });

  if (confirmRunYesButton) {
    confirmRunYesButton.addEventListener("click", function () {
      const commandId = runConfirmState.commandId;
      const shellPath = runConfirmState.selectedShellPath || null;
      const shellName = runConfirmState.selectedShellName || null;
      const activeFsPath = state.workspaceFolder || null;
      const autoValues = runConfirmState.autoValues;
      runConfirmState = {
        commandId: null,
        resolvedCommand: "",
        selectedShellPath: null,
        selectedShellName: null,
      };
      render();

      if (!commandId) {
        return;
      }

      // Runs exactly the auto variable values displayed in the modal
      dispatchCommandAction(commandId, "run", shellPath, shellName, activeFsPath, autoValues);
    });
  }

  if (confirmRunNoButton) {
    confirmRunNoButton.addEventListener("click", function () {
      runConfirmState = {
        commandId: null,
        resolvedCommand: "",
        selectedShellPath: null,
        selectedShellName: null,
      };
      render();
    });
  }

  if (confirmRunVariablesButton) {
    confirmRunVariablesButton.addEventListener("click", function () {
      const commandId = runConfirmState.commandId;

      if (!commandId) {
        return;
      }

      const command = findCommandById(commandId);

      if (!command) {
        return;
      }

      const allVars = collectVariables([command.command]);

      const rememberMap = getCommandRemember(commandId);
      const inputValues = {};
      const rememberFlags = {};
      const localScopeBuffer = {};
      const globalScopeBuffer = {};
      const sessionScopeBuffer = {};

      allVars.forEach(function (name) {
        const pref = rememberMap[name] || "off";
        var lv = getCommandLocalDraft(commandId)[name];
        var gv = getCommandGlobalDraft(commandId)[name];
        var sv = getCommandSessionDraft(commandId)[name];
        localScopeBuffer[name] = lv !== undefined ? lv : "";
        globalScopeBuffer[name] = gv !== undefined ? gv : "";
        sessionScopeBuffer[name] = sv !== undefined ? sv : "";
        rememberFlags[name] = pref;
        inputValues[name] = pref === "local" ? localScopeBuffer[name] : pref === "global" ? globalScopeBuffer[name] : sessionScopeBuffer[name];
      });

      variableInputState = {
        commandId,
        action: "run",
        missingVariables: allVars,
        inputValues,
        rememberFlags,
        localScopeBuffer,
        globalScopeBuffer,
        sessionScopeBuffer,
        returnToRunConfirm: true,
      };

      render();
    });
  }

  // Bind custom selects for enum variables in variable input modal
  document.querySelectorAll(".enum-input-wrap[data-variable-name]").forEach(function (wrapEl) {
    const varName = wrapEl.dataset.variableName;
    if (!varName) {
      return;
    }
    bindCustomSelect("enum-var-wrap-" + varName, "enum-var-btn-" + varName, "enum-var-menu-" + varName, function (selectedValue) {
      const customInput = wrapEl.querySelector(".variable-modal-custom-input");
      if (selectedValue === "__custom__") {
        if (customInput) {
          customInput.classList.remove("hidden");
          customInput.value = "";
          customInput.removeAttribute("data-is-empty-value");
          customInput.readOnly = false;
          customInput.focus();
        }
        variableInputState.inputValues[varName] = "";
      } else {
        if (customInput) {
          customInput.classList.add("hidden");
          customInput.value = selectedValue;
          customInput.removeAttribute("data-is-empty-value");
          customInput.readOnly = false;
        }
        variableInputState.inputValues[varName] = selectedValue;
      }
    });
  });

  // Bind the On/Off switches of Toggle variables in the variable input modal.
  // The state is kept in inputValues; Confirm writes it to the active scope buffer.
  document.querySelectorAll(".variable-modal-toggle").forEach(function (switchEl) {
    switchEl.addEventListener("click", function () {
      const isOn = switchEl.getAttribute("aria-checked") !== "true";
      setVariableToggleSwitch(switchEl, isOn);
      variableInputState.inputValues[switchEl.dataset.variableName] = isOn ? RUNBOX_TOGGLE_ON : "";
    });
  });

  // Bind toggle switches in variable input modal — switches active scope + updates input/dropdown value
  document.querySelectorAll(".variable-modal-remember-toggle").forEach(function (container) {
    container.querySelectorAll(".toggle-option-3").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) {
          return;
        }

        const varName = container.dataset.variableName;
        const commandId = variableInputState.commandId;
        const newScope = btn.dataset.value;

        // Find the modal text input and the enum wrap for this variable
        const inputEl = document.querySelector('.variable-modal-input[data-variable-name="' + varName + '"]');
        const enumWrap = document.getElementById("enum-var-wrap-" + varName);

        // Determine the current value from the modal (enum dropdown or text input)
        var currentActiveVal = variableInputState.inputValues[varName] || "";
        if (inputEl && !inputEl.classList.contains("hidden")) {
          currentActiveVal = inputEl.dataset.isEmptyValue === "true" ? RUNBOX_EMPTY_VALUE : inputEl.value;
        }

        // Step 1: Save current value to current scope BUFFER (not scope draft)
        const currentActiveBtn = container.querySelector(".toggle-option-3.active");
        const currentScope = currentActiveBtn ? currentActiveBtn.dataset.value : "off";
        if (variableInputState.localScopeBuffer && currentScope === "local") {
          variableInputState.localScopeBuffer[varName] = currentActiveVal;
        } else if (variableInputState.globalScopeBuffer && currentScope === "global") {
          variableInputState.globalScopeBuffer[varName] = currentActiveVal;
        } else if (variableInputState.sessionScopeBuffer) {
          variableInputState.sessionScopeBuffer[varName] = currentActiveVal;
        }

        // Step 2: Update active class
        container.querySelectorAll(".toggle-option-3").forEach(function (b) {
          b.classList.remove("active");
        });
        btn.classList.add("active");

        // Step 3: Update rememberFlag
        variableInputState.rememberFlags[varName] = newScope;

        // Step 4: Load new scope's value from BUFFER
        var newVal = "";
        if (variableInputState.localScopeBuffer && newScope === "local") {
          newVal = variableInputState.localScopeBuffer[varName] || "";
        } else if (variableInputState.globalScopeBuffer && newScope === "global") {
          newVal = variableInputState.globalScopeBuffer[varName] || "";
        } else if (variableInputState.sessionScopeBuffer) {
          newVal = variableInputState.sessionScopeBuffer[varName] || "";
        }
        variableInputState.inputValues[varName] = newVal;

        // Step 5a: Update text input (for non-enum or enum custom input)
        if (inputEl) {
          const isEmptyValue = newVal === RUNBOX_EMPTY_VALUE;
          inputEl.value = isEmptyValue ? "[EmptyValue]" : newVal;
          inputEl.readOnly = isEmptyValue;
          if (isEmptyValue) {
            inputEl.setAttribute("data-is-empty-value", "true");
          } else {
            inputEl.removeAttribute("data-is-empty-value");
          }
          inputEl.removeAttribute("data-pre-empty-value");
        }

        // Step 5a2: If this is a Toggle variable, show the new scope's On/Off state
        const toggleSwitchEl = document.querySelector('.variable-modal-toggle[data-variable-name="' + varName + '"]');
        if (toggleSwitchEl) {
          setVariableToggleSwitch(toggleSwitchEl, newVal === RUNBOX_TOGGLE_ON);
        }

        // Step 5b: If this is an Enum variable, also update the dropdown selection
        if (enumWrap && commandId) {
          const command = findCommandById(commandId);
          const enumMeta = command && command.variableMeta && command.variableMeta[varName];
          const isEnum = enumMeta && enumMeta.type === "enum" && enumMeta.enumValues && enumMeta.enumValues.length > 0;
          if (isEnum) {
            const displayVal = newVal === RUNBOX_EMPTY_VALUE ? "" : newVal;
            const isInEnum = enumMeta.enumValues.some(function (ev) {
              return ev.value === displayVal;
            });
            const btnEl = document.getElementById("enum-var-btn-" + varName);
            const menuEl = document.getElementById("enum-var-menu-" + varName);
            const customEl = enumWrap.querySelector(".variable-modal-custom-input");

            if (isInEnum) {
              // Show the selected enum option
              if (btnEl) {
                var lbl = btnEl.querySelector(".cs-btn-label");
                if (lbl) lbl.textContent = displayVal;
              }
              if (menuEl) {
                menuEl.querySelectorAll(".cs-item").forEach(function (item) {
                  item.querySelectorAll(".cs-check").forEach(function (el) {
                    el.remove();
                  });
                  if (item.dataset.value === displayVal) {
                    item.insertAdjacentHTML("beforeend", icons.checkmark);
                  }
                });
              }
              if (customEl) {
                customEl.classList.add("hidden");
              }
              if (inputEl) {
                inputEl.classList.add("hidden");
              }
            } else {
              // Switch to custom input mode
              if (btnEl) {
                var lbl2 = btnEl.querySelector(".cs-btn-label");
                if (lbl2) lbl2.textContent = "✏️ Custom value...";
              }
              if (menuEl) {
                menuEl.querySelectorAll(".cs-item").forEach(function (item) {
                  item.querySelectorAll(".cs-check").forEach(function (el) {
                    el.remove();
                  });
                  if (item.dataset.value === "__custom__") {
                    item.insertAdjacentHTML("beforeend", icons.checkmark);
                  }
                });
              }
              // When newVal is RUNBOX_EMPTY_VALUE, Step 5a already set the correct "[EmptyValue]" readonly state — don't overwrite
              if (customEl) {
                customEl.classList.remove("hidden");
                if (newVal !== RUNBOX_EMPTY_VALUE) {
                  customEl.value = displayVal;
                }
              }
              if (inputEl) {
                inputEl.classList.remove("hidden");
                if (newVal !== RUNBOX_EMPTY_VALUE) {
                  inputEl.value = displayVal;
                }
              }
            }
          }
        }

        // Step 6: Update scope indicator dots
        updateScopeIndicatorDots(container, varName, {
          local: getCommandLocalDraft(commandId),
          global: getCommandGlobalDraft(commandId),
        });
      });
    });
  });

  var variableInputConfirmButton = document.getElementById("btn-variable-input-confirm");
  var variableInputCancelButton = document.getElementById("btn-variable-input-cancel");

  if (variableInputConfirmButton) {
    variableInputConfirmButton.addEventListener("click", function () {
      const commandId = variableInputState.commandId;
      const action = variableInputState.action;

      if (!commandId || !action) {
        variableInputState = {
          commandId: null,
          action: null,
          missingVariables: [],
          inputValues: {},
          rememberFlags: {},
          returnToRunConfirm: false,
        };
        render();
        return;
      }

      // Collect remember flags from toggle switches in the modal DOM
      document.querySelectorAll(".variable-modal-remember-toggle").forEach(function (container) {
        const varName = container.dataset.variableName;
        const activeBtn = container.querySelector(".toggle-option-3.active");
        variableInputState.rememberFlags[varName] = activeBtn ? activeBtn.dataset.value : "off";
      });

      // Collect current DOM values → update the active scope's buffer
      function bufferModalValue(varName, val) {
        variableInputState.inputValues[varName] = val;
        const scope = variableInputState.rememberFlags[varName] || "off";
        if (scope === "local" && variableInputState.localScopeBuffer) {
          variableInputState.localScopeBuffer[varName] = val;
        } else if (scope === "global" && variableInputState.globalScopeBuffer) {
          variableInputState.globalScopeBuffer[varName] = val;
        } else if (variableInputState.sessionScopeBuffer) {
          variableInputState.sessionScopeBuffer[varName] = val;
        }
      }
      document.querySelectorAll(".variable-modal-input").forEach(function (input) {
        const varName = input.dataset.variableName;
        if (!varName) return;
        bufferModalValue(varName, input.dataset.isEmptyValue === "true" ? RUNBOX_EMPTY_VALUE : input.value);
      });
      // Toggle switches: On is stored as RUNBOX_TOGGLE_ON, Off as no value
      document.querySelectorAll(".variable-modal-toggle").forEach(function (switchEl) {
        const varName = switchEl.dataset.variableName;
        if (!varName) return;
        bufferModalValue(varName, switchEl.getAttribute("aria-checked") === "true" ? RUNBOX_TOGGLE_ON : "");
      });

      // Write ALL scope buffers to their respective scope drafts (Cancel-safe approach)
      variableInputState.missingVariables.forEach(function (varName) {
        if (variableInputState.localScopeBuffer && variableInputState.localScopeBuffer[varName] !== undefined) {
          getCommandLocalDraft(commandId)[varName] = variableInputState.localScopeBuffer[varName];
        }
        if (variableInputState.globalScopeBuffer && variableInputState.globalScopeBuffer[varName] !== undefined) {
          getCommandGlobalDraft(commandId)[varName] = variableInputState.globalScopeBuffer[varName];
        }
        if (variableInputState.sessionScopeBuffer && variableInputState.sessionScopeBuffer[varName] !== undefined) {
          getCommandSessionDraft(commandId)[varName] = variableInputState.sessionScopeBuffer[varName];
        }
      });

      // Apply remember flags → update commandRemember (scope preference)
      const rememberMap = getCommandRemember(commandId);
      Object.keys(variableInputState.rememberFlags).forEach(function (varName) {
        rememberMap[varName] = variableInputState.rememberFlags[varName];
      });
      uiState.commandRemember[commandId] = rememberMap;

      // Always persist — buildCommandVariablesPayload writes only non-empty scope values
      persistCommandVariables(commandId);

      // Close variable input modal
      variableInputState = {
        commandId: null,
        action: null,
        missingVariables: [],
        inputValues: {},
        rememberFlags: {},
        returnToRunConfirm: false,
      };

      if (action === "run") {
        const command = findCommandById(commandId);

        if (command) {
          // Returning from "Edit Variables" inside the same Run Confirm session
          // keeps the shell picked there; a fresh run resolves it per command.
          const keepSessionShell = runConfirmState.commandId === commandId;
          const runShell = resolveRunShell(command);
          runConfirmState = {
            commandId,
            resolvedCommand: resolveCommandTemplate(command),
            selectedShellPath: keepSessionShell ? runConfirmState.selectedShellPath : runShell.shellPath,
            selectedShellName: keepSessionShell ? runConfirmState.selectedShellName : runShell.shellName,
            autoRequestId: null,
            autoValues: null,
          };
          requestRunConfirmAutoValues();
        }

        render();
        return;
      }

      render();
      dispatchCommandAction(commandId, action, null, null);
    });
  }

  if (variableInputCancelButton) {
    variableInputCancelButton.addEventListener("click", function () {
      const returnToRunConfirm = variableInputState.returnToRunConfirm;
      variableInputState = {
        commandId: null,
        action: null,
        missingVariables: [],
        inputValues: {},
        rememberFlags: {},
        returnToRunConfirm: false,
      };

      if (!returnToRunConfirm) {
        runConfirmState = {
          commandId: null,
          resolvedCommand: "",
          selectedShellPath: null,
          selectedShellName: null,
        };
      }

      render();
    });
  }

  var confirmDeleteYesButton = document.getElementById("btn-confirm-delete-yes");
  var confirmDeleteNoButton = document.getElementById("btn-confirm-delete-no");

  if (confirmDeleteYesButton) {
    confirmDeleteYesButton.addEventListener("click", function () {
      executeDeleteConfirm();
    });
  }

  if (confirmDeleteNoButton) {
    confirmDeleteNoButton.addEventListener("click", function () {
      deleteConfirmState = { type: null, id: null, title: "", template: "" };
      render();
    });
  }

  bindEditConflictModalEvents();
}

/** Execute the pending delete action based on deleteConfirmState */
function executeDeleteConfirm() {
  var type = deleteConfirmState.type;
  var id = deleteConfirmState.id;

  deleteConfirmState = { type: null, id: null, title: "", template: "" };

  if (type === "clearRecent") {
    // Run history lives in both the global commands and the "Current Workspace"
    // commands; the extension clears both files in a single "clearRecent" message.
    (state.data.commands || []).concat(state.workspaceCommands.commands || []).forEach(function (cmd) {
      delete cmd.lastRunAt;
      delete cmd.runCount;
    });
    uiState.pendingSaveMessage = "Recent history cleared.";
    render();
    vscode.postMessage({ type: "clearRecent" });
    return;
  }

  if (type === "category") {
    state.data.categories = (state.data.categories || []).filter(function (category) {
      return category.id !== id;
    });

    state.data.commands = (state.data.commands || []).filter(function (command) {
      return command.categoryId !== id;
    });

    if (uiState.selectedCategoryId === id) {
      uiState.selectedCategoryId = "";
      saveUiPreference("selectedCategoryId", "");
      uiState.selectedGroupId = "all";
      saveUiPreference("selectedGroupId", "all");
      uiState.categoriesSelectedGroupId = "all";
      saveUiPreference("categoriesSelectedGroupId", "all");
    }

    if (uiState.editingCommandId) {
      var editCmd = findCommandById(uiState.editingCommandId);

      if (!editCmd) {
        commandFormBuffer.clear();
        uiState.editingCommandId = null;
      }
    }

    persistGlobalOperation({ type: "deleteCategory", categoryId: id }, "Category deleted.");
    return;
  }

  if (type === "group") {
    var selectedCategory = getSelectedCategory();

    if (selectedCategory && selectedCategory.isCurrentWorkspace) {
      state.workspaceCommands.groups = (state.workspaceCommands.groups || []).filter(function (group) {
        return group.id !== id;
      });

      (state.workspaceCommands.commands || []).forEach(function (command) {
        if (command.groupId === id) {
          command.groupId = "";
        }
      });

      if (uiState.selectedGroupId === id) {
        uiState.selectedGroupId = "all";
        saveUiPreference("selectedGroupId", "all");
      }
      if (uiState.categoriesSelectedGroupId === id) {
        uiState.categoriesSelectedGroupId = "all";
        saveUiPreference("categoriesSelectedGroupId", "all");
      }

      persistWorkspaceOperation({ type: "deleteGroup", groupId: id }, "Group deleted.");
      return;
    }

    if (selectedCategory) {
      selectedCategory.groups = (selectedCategory.groups || []).filter(function (group) {
        return group.id !== id;
      });

      (state.data.commands || []).forEach(function (command) {
        if (command.categoryId === selectedCategory.id && command.groupId === id) {
          command.groupId = "";
        }
      });
    }

    if (uiState.selectedGroupId === id) {
      uiState.selectedGroupId = "all";
      saveUiPreference("selectedGroupId", "all");
    }
    if (uiState.categoriesSelectedGroupId === id) {
      uiState.categoriesSelectedGroupId = "all";
      saveUiPreference("categoriesSelectedGroupId", "all");
    }

    persistGlobalOperation({ type: "deleteGroup", categoryId: selectedCategory ? selectedCategory.id : "", groupId: id }, "Group deleted.");
    return;
  }

  if (type === "command") {
    var isWorkspaceCmd = isWorkspaceCommand(id);

    if (isWorkspaceCmd) {
      state.workspaceCommands.commands = (state.workspaceCommands.commands || []).filter(function (command) {
        return command.id !== id;
      });
    } else {
      state.data.commands = (state.data.commands || []).filter(function (command) {
        return command.id !== id;
      });
    }

    delete uiState.commandLocalDrafts[id];
    delete uiState.commandGlobalDrafts[id];
    delete uiState.commandSessionDrafts[id];
    delete uiState.commandRemember[id];

    if (state.commandVariables.commands && Object.prototype.hasOwnProperty.call(state.commandVariables.commands, id)) {
      delete state.commandVariables.commands[id];
    }

    if (state.globalCommandVariables && state.globalCommandVariables.commands && Object.prototype.hasOwnProperty.call(state.globalCommandVariables.commands, id)) {
      delete state.globalCommandVariables.commands[id];
    }

    if (uiState.editingCommandId === id) {
      commandFormBuffer.clear();
      uiState.editingCommandId = null;
      runConfirmState = {
        commandId: null,
        resolvedCommand: "",
        selectedShellPath: null,
        selectedShellName: null,
      };
      uiState.activeTab = "commands";
    }

    // The drafts of this command were deleted above, so this removes its stored
    // Local and Global variable values from disk.
    persistCommandVariables(id);

    if (isWorkspaceCmd) {
      persistWorkspaceOperation({ type: "deleteCommand", commandId: id }, "Command deleted.");
    } else {
      persistGlobalOperation({ type: "deleteCommand", commandId: id }, "Command deleted.");
    }
    return;
  }
}
