// ============================================================================
// GLOBAL ABSTRACTION TREE MODAL (CASCADING HIERARCHIES + STANDARDIZED COLORS)
// ============================================================================
function arraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function findExactConfig(cfgTuple, requirePositiveBehaviors = false) {
  const cfgs = (state.meta && state.meta.configurations) || [];
  const found = cfgs.find((c) => arraysEqual(c.cfg, cfgTuple)) || null;
  if (found && requirePositiveBehaviors && !(found.n_behaviors > 0)) {
    return null;
  }
  return found;
}

function findBestCompatibleConfig(targetCfg, anchorObjIdx, anchorLevel) {
  const cfgs = (state.meta && state.meta.configurations) || [];
  // Only snap to configurations that actually have at least 1 Behavior (n_behaviors > 0)
  const candidates = cfgs.filter((c) => c.cfg[anchorObjIdx] === anchorLevel && c.n_behaviors > 0);
  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    let diffA = 0;
    let diffB = 0;
    for (let i = 0; i < targetCfg.length; i++) {
      if (a.cfg[i] !== targetCfg[i]) diffA++;
      if (b.cfg[i] !== targetCfg[i]) diffB++;
    }
    if (diffA !== diffB) return diffA - diffB;
    for (let i = 0; i < a.cfg.length; i++) {
      if (a.cfg[i] !== b.cfg[i]) return a.cfg[i] - b.cfg[i];
    }
    return a.cfg_idx - b.cfg_idx;
  });
  return candidates[0];
}

function buildConfigTreeHtml(cfgTuple, interactive = false, anchorIdx = 0) {
  const types = (state.meta && state.meta.types) || [];
  const levelNames = (state.meta && state.meta.level_names) || {};
  const levelDag = (state.meta && state.meta.level_dag) || {};
  const configs = (state.meta && state.meta.configurations) || [];

  const renderNodeHtml = (tIdx, lvIdx, lvName, activeLv, pal) => {
    const isSelected = lvIdx === activeLv;
    if (!interactive) {
      return `<span class="tree-lv-node ${isSelected ? "selected" : ""}" data-tidx="${tIdx}" data-lv="${lvIdx}" style="${
        isSelected
          ? `background:${pal.border};color:#ffffff;border-color:${pal.border};`
          : `background:#ffffff;color:#475569;border-color:#cbd5e1;`
      }">Lv.${lvIdx}: ${lvName}</span>`;
    }

    const matchingAny = configs.filter((c) => c.cfg[tIdx] === lvIdx);
    const existsGlobally = matchingAny.length > 0;
    const matchingPositiveGlobal = matchingAny.filter((c) => c.n_behaviors > 0);

    const matchingWithAnchor =
      tIdx === anchorIdx
        ? matchingAny
        : matchingAny.filter((c) => c.cfg[anchorIdx] === cfgTuple[anchorIdx]);
    const matchingPositiveWithAnchor = matchingWithAnchor.filter((c) => c.n_behaviors > 0);

    const testTuple = [...cfgTuple];
    testTuple[tIdx] = lvIdx;
    const exactCfg = findExactConfig(testTuple);
    const isExactZeroBeh = Boolean(exactCfg && exactCfg.n_behaviors === 0);
    const isDirectPositiveMatch = Boolean(exactCfg && exactCfg.n_behaviors > 0);

    const isZeroBeh =
      existsGlobally &&
      (isExactZeroBeh ||
        matchingPositiveGlobal.length === 0 ||
        (matchingWithAnchor.length > 0 && matchingPositiveWithAnchor.length === 0));
    const compatibleValid = !isZeroBeh && matchingPositiveWithAnchor.length > 0;
    const requiresCascade = compatibleValid && !isDirectPositiveMatch;
    const isClickable = isSelected || compatibleValid;

    let cls = "tree-lv-btn";
    if (isSelected) cls += " selected";
    else if (isZeroBeh) cls += " zero-beh";
    else if (!compatibleValid) cls += " disabled";
    else if (requiresCascade) cls += " cascade-hint";

    const styleStr = isSelected
      ? `background:${pal.border};color:#ffffff;border-color:${pal.border};`
      : compatibleValid
      ? `background:${pal.bg};color:${pal.text};border-color:${pal.border};`
      : "";

    const titleStr = !existsGlobally
      ? S("modal_abs_tooltip_unmined", "Livello non presente in alcuna configurazione minata")
      : isZeroBeh
      ? S(
          "modal_abs_tooltip_zero_beh",
          "Configurazione analizzata ma con 0 Behaviors estratti (nessun pattern supera il supporto minimo) — Non selezionabile"
        )
      : !compatibleValid
      ? `${S("modal_abs_tooltip_incompatible", "Incompatibile con")} ${types[anchorIdx]}:${
          (levelNames[types[anchorIdx]] || [])[cfgTuple[anchorIdx]]
        }`
      : requiresCascade
      ? S(
          "modal_abs_tooltip_cascade",
          "Clicca per selezionare (adatterà automaticamente gli altri oggetti a una configurazione con Behaviors > 0)"
        )
      : S("modal_abs_tooltip_direct", "Clicca per selezionare questo livello");

    const zeroBadgeHtml =
      isZeroBeh && !isSelected
        ? `<span class="zero-beh-pill">${S("modal_abs_zero_beh_badge", "0 Beh")}</span>`
        : "";

    return `<button type="button" class="${cls}" data-tidx="${tIdx}" data-lv="${lvIdx}" ${
      !isClickable ? "disabled" : ""
    } style="${styleStr}" title="${titleStr}"><span>Lv.${lvIdx}: ${lvName}${
      requiresCascade && !isSelected ? " ⇄" : ""
    }</span>${zeroBadgeHtml}</button>`;
  };

  return types
    .map((t, tIdx) => {
      const levels = levelNames[t] || [];
      const activeLv = cfgTuple[tIdx];
      const pal = getObjectColor(t);
      const dag = levelDag[t];

      let innerHtml = "";
      if (dag && dag.depths && dag.cover_up) {
        const byDepth = {};
        let maxD = 0;
        levels.forEach((lvName, lvIdx) => {
          const d = Number(dag.depths[String(lvIdx)] ?? lvIdx);
          if (d > maxD) maxD = d;
          if (!byDepth[d]) byDepth[d] = [];
          byDepth[d].push({ lvIdx, lvName });
        });

        let colsHtml = "";
        for (let d = 0; d <= maxD; d++) {
          const items = byDepth[d] || [];
          if (!items.length) continue;
          colsHtml += `<div class="dag-depth-col">${items
            .map((it) => renderNodeHtml(tIdx, it.lvIdx, it.lvName, activeLv, pal))
            .join("")}</div>`;
        }

        innerHtml = `
          <div class="dag-levels-canvas" data-obj-type="${escapeXml(t)}" data-tidx="${tIdx}">
            <svg class="dag-arrows-svg"></svg>
            <div class="dag-columns-row">${colsHtml}</div>
          </div>
        `;
      } else {
        const nodesHtml = levels
          .map((lvName, lvIdx) => renderNodeHtml(tIdx, lvIdx, lvName, activeLv, pal))
          .join(`<span class="tree-arrow">➔</span>`);
        innerHtml = `<div class="tree-levels-chain">${nodesHtml}</div>`;
      }

      return `
        <div class="tree-branch-row" style="border-left:4px solid ${pal.border};background:${pal.bg}22;">
          <div class="tree-obj-badge" style="background:${pal.bg};color:${pal.text};border:1.5px solid ${pal.border};">
            <span class="obj-color-dot" style="background:${pal.border};"></span>
            ${t}
          </div>
          ${innerHtml}
        </div>
      `;
    })
    .join("");
}

function drawAbstractionDagArrows(rootEl) {
  if (!rootEl || !state.meta || !state.meta.level_dag) return;
  const canvases = rootEl.querySelectorAll(".dag-levels-canvas");
  canvases.forEach((canvas) => {
    const svg = canvas.querySelector(".dag-arrows-svg");
    const row = canvas.querySelector(".dag-columns-row");
    const objType = canvas.dataset.objType;
    const tIdx = Number(canvas.dataset.tidx);
    const dag = state.meta.level_dag[objType];
    if (!svg || !row || !dag || !dag.cover_up) return;

    const w = Math.max(canvas.clientWidth, row.scrollWidth + 8);
    const h = Math.max(canvas.clientHeight, row.scrollHeight + 8);
    svg.setAttribute("width", String(w));
    svg.setAttribute("height", String(h));
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    const pal = getObjectColor(objType);
    const markerId = `dag-arr-${tIdx}-${Math.random().toString(36).slice(2, 7)}`;
    let paths = `<defs>
      <marker id="${markerId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="${pal.border}" opacity="0.88"/>
      </marker>
    </defs>`;

    const canvasRect = canvas.getBoundingClientRect();
    const scrollLeft = canvas.scrollLeft || 0;
    const scrollTop = canvas.scrollTop || 0;

    const nodeBoxes = [];
    canvas.querySelectorAll(`[data-tidx="${tIdx}"][data-lv]`).forEach((el) => {
      const r = el.getBoundingClientRect();
      nodeBoxes.push({
        lv: String(el.dataset.lv),
        left: r.left - canvasRect.left + scrollLeft,
        right: r.right - canvasRect.left + scrollLeft,
        top: r.top - canvasRect.top + scrollTop,
        bottom: r.bottom - canvasRect.top + scrollTop,
        cy: r.top + r.height / 2 - canvasRect.top + scrollTop,
      });
    });

    const boxByLv = new Map(nodeBoxes.map((b) => [b.lv, b]));
    let bypassCount = 0;
    let maxH = h;

    Object.entries(dag.cover_up).forEach(([uStr, vList]) => {
      const uBox = boxByLv.get(String(uStr));
      if (!uBox) return;
      const x1 = uBox.right;
      const y1 = uBox.cy;

      (vList || []).forEach((v) => {
        const vBox = boxByLv.get(String(v));
        if (!vBox) return;
        const x2 = vBox.left - 2;
        const y2 = vBox.cy;
        paths += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${pal.border}" stroke-opacity="0.86" stroke-width="1.9" marker-end="url(#${markerId})"/>`;
      });
    });

    if (maxH > h) {
      svg.setAttribute("height", String(maxH));
      svg.setAttribute("viewBox", `0 0 ${w} ${maxH}`);
    }
    svg.innerHTML = paths;
  });
}

function openAbstractionModal() {
  if (!state.meta) return;
  const currentCfg = state.meta.configurations[state.cfgIdx];
  state.draftCfg = currentCfg ? [...currentCfg.cfg] : [];
  state.draftAnchorIdx = 0;
  document.getElementById("abstraction-modal")?.classList.remove("hidden");
  renderAbstractionModalContent();
}

function closeAbstractionModal() {
  document.getElementById("abstraction-modal")?.classList.add("hidden");
}

function renderAbstractionModalContent() {
  const treeEl = document.getElementById("abstraction-tree-container");
  const sumEl = document.getElementById("abstraction-selected-summary");
  if (!treeEl || !sumEl || !state.meta) return;

  treeEl.innerHTML = buildConfigTreeHtml(state.draftCfg, true, state.draftAnchorIdx);
  requestAnimationFrame(() => drawAbstractionDagArrows(treeEl));

  treeEl.querySelectorAll(".tree-lv-btn:not(:disabled)").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tIdx = Number(btn.dataset.tidx);
      const lv = Number(btn.dataset.lv);
      state.draftAnchorIdx = tIdx;

      const candidate = [...state.draftCfg];
      candidate[tIdx] = lv;
      const exact = findExactConfig(candidate, true);
      if (exact) {
        state.draftCfg = [...exact.cfg];
      } else {
        const snapped = findBestCompatibleConfig(state.draftCfg, tIdx, lv);
        if (snapped) {
          state.draftCfg = [...snapped.cfg];
        }
      }
      renderAbstractionModalContent();
    });
  });

  const matched = findExactConfig(state.draftCfg);
  if (!matched) {
    sumEl.innerHTML = `<div class="abs-summary-empty">⚠️ Combinazione non presente nel file minato.</div>`;
    return;
  }

  const types = state.meta.types || [];
  const levelNames = state.meta.level_names || {};
  const chipsHtml = types
    .map((t, i) => {
      const pal = getObjectColor(t);
      const lvIdx = matched.cfg[i];
      const lvName = (levelNames[t] && levelNames[t][lvIdx]) || `lv${lvIdx}`;
      return `<span class="obj-color-chip" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};">
        <span class="obj-color-dot" style="background:${pal.border};"></span><strong>${t}</strong>: ${lvName}
      </span>`;
    })
    .join("");

  const isCurrent = matched.cfg_idx === state.cfgIdx;

  const allCfgs = state.meta.configurations || [];
  // Dynamic tabular column widths with required minimums: Behaviors >=3ch, K >=4ch, Comp/Red >=6.5ch ("100.0%")
  const maxBehDigits = Math.max(3, ...allCfgs.map((c) => String(c.n_behaviors ?? 0).length));
  const maxKDigits = Math.max(4, ...allCfgs.map((c) => String(c.K ?? 0).length));
  const colStyleVars = `--abs-beh-w:${maxBehDigits + 0.5}ch;--abs-k-w:${maxKDigits + 0.5}ch;--abs-pct-w:6.5ch;`;

  const renderCfgRowContent = (c, isTrigger = false) => {
    const rowIsActive = c.cfg_idx === state.cfgIdx;
    const rowIsPreview = c.cfg_idx === matched.cfg_idx && !rowIsActive;
    const compPct = (Number(c.compression || 0) * 100).toFixed(1) + "%";
    const redPct = (Number(c.reduction || 0) * 100).toFixed(1) + "%";
    const statusText = rowIsActive
      ? `<span class="abs-row-status active">${S("modal_abs_status_active", "Attiva")}</span>`
      : rowIsPreview
      ? `<span class="abs-row-status preview">${S("modal_abs_status_preview", "In anteprima")}</span>`
      : "";
    return `
      <span class="abs-row-left">
        <span class="abs-radio ${rowIsActive ? "is-active" : rowIsPreview ? "is-preview" : ""}" aria-hidden="true"></span>
        <span class="abs-row-id">γ #${c.cfg_idx}</span>
        <code class="abs-tuple-code">(${c.cfg.join(", ")})</code>
        ${statusText}
      </span>
      <span class="abs-row-kpis">
        <span class="abs-kpi-pill">
          <span class="abs-kpi-lbl">${S("modal_abs_kpi_beh_short", "Behaviors")}</span>
          <strong class="abs-kpi-num abs-col-beh">${c.n_behaviors}</strong>
        </span>
        <span class="abs-kpi-pill">
          <span class="abs-kpi-lbl">${S("modal_abs_kpi_k_short", "Classi Eq. (K)")}</span>
          <strong class="abs-kpi-num abs-col-k">${c.K}</strong>
        </span>
        <span class="abs-kpi-pill">
          <span class="abs-kpi-lbl">${S("modal_abs_kpi_comp_short", "Compressione")}</span>
          <strong class="abs-kpi-num abs-col-pct">${compPct}</strong>
        </span>
        <span class="abs-kpi-pill">
          <span class="abs-kpi-lbl">${S("modal_abs_kpi_red_short", "Riduzione")}</span>
          <strong class="abs-kpi-num abs-col-pct">${redPct}</strong>
        </span>
        ${isTrigger ? `<span class="abs-caret">${state.absDropdownOpen ? "▲" : "▼"}</span>` : `<span class="abs-caret-spacer"></span>`}
      </span>
    `;
  };

  const menuRowsHtml = allCfgs
    .map((c) => {
      const rowIsActive = c.cfg_idx === state.cfgIdx;
      const rowIsSelected = c.cfg_idx === matched.cfg_idx;
      const isEmpty = c.n_behaviors === 0;
      const cls = [
        "abs-dd-row",
        rowIsActive ? "is-active-cfg" : "",
        rowIsSelected && !rowIsActive ? "is-preview-cfg" : "",
        isEmpty ? "is-empty-cfg" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<button type="button" class="${cls}" data-cfg-idx="${c.cfg_idx}" ${isEmpty ? "disabled" : ""}>${renderCfgRowContent(c, false)}</button>`;
    })
    .join("");

  const triggerCls = [
    "abs-dd-trigger",
    isCurrent ? "is-active-cfg" : "is-preview-cfg",
  ].join(" ");

  const footerStatusText = isCurrent
    ? `<span class="abs-footer-status active">${S("modal_abs_status_active", "Attiva")}</span>`
    : `<span class="abs-footer-status preview">${S("modal_abs_status_preview", "In anteprima")}</span>`;

  sumEl.innerHTML = `
    <div class="abs-dd-card" id="abs-cfg-dropdown-card" style="${colStyleVars}">
      <button type="button" class="${triggerCls}" id="abs-dd-trigger" aria-expanded="${state.absDropdownOpen ? "true" : "false"}">
        ${renderCfgRowContent(matched, true)}
      </button>
      <div class="abs-dd-menu ${state.absDropdownOpen ? "" : "hidden"}" id="abs-dd-menu">
        ${menuRowsHtml}
      </div>
    </div>
    <div class="abs-bottom-bar">
      <div class="abs-bottom-left">
        <div class="abs-summary-chips">${chipsHtml}</div>
        ${footerStatusText}
      </div>
      <button type="button" class="btn btn-primary" id="btn-apply-abstraction-cfg">
        ${isCurrent ? S("modal_abs_btn_keep", "✓ Mantieni Configurazione") : S("modal_abs_btn_apply_short", "Applica Configurazione")}
      </button>
    </div>
  `;

  document.getElementById("abs-dd-trigger")?.addEventListener("click", () => {
    state.absDropdownOpen = !state.absDropdownOpen;
    const menu = document.getElementById("abs-dd-menu");
    const trig = document.getElementById("abs-dd-trigger");
    menu?.classList.toggle("hidden", !state.absDropdownOpen);
    trig?.setAttribute("aria-expanded", String(state.absDropdownOpen));
    const caret = trig?.querySelector(".abs-caret");
    if (caret) caret.textContent = state.absDropdownOpen ? "▲" : "▼";
  });

  sumEl.querySelectorAll(".abs-dd-row:not(:disabled)").forEach((rowBtn) => {
    rowBtn.addEventListener("click", () => {
      const chosenIdx = Number(rowBtn.dataset.cfgIdx);
      const chosen = allCfgs.find((c) => c.cfg_idx === chosenIdx);
      if (chosen) {
        state.draftCfg = [...chosen.cfg];
        state.absDropdownOpen = false;
        renderAbstractionModalContent();
      }
    });
  });

  document.getElementById("btn-apply-abstraction-cfg")?.addEventListener("click", () => {
    if (matched.cfg_idx !== state.cfgIdx) {
      state.cfgIdx = matched.cfg_idx;
      state.selectedBehaviorIdx = 0;
      state.checkedBehaviorIndices.clear();
      state.netCompareSelected = [];
      state.netNavMode = true;
      state.netNavPath = [];
      state.netNavData = null;
      state.focalBehaviorIdx = null;
      state.peOffset = 0;
      updateCompareBtn();
      updateNetCompareUi();
      updateNetNavUi();
      closeAbstractionModal();
      refreshAll(true);
    } else {
      closeAbstractionModal();
    }
  });
}

