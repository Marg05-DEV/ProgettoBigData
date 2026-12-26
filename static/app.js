/* ==========================================================================
   OCPM Behavior Analytics — Frontend Controller
   - Page 1: Situation Table (left) + Collapsible KPI-Range Behavior Distribution (right)
   - Page 2: Behaviors List (header sorting, paper KPIs, max-2 comparison modal)
   - Page 3: Visual Analytics (Focal Ego-Network Top/Flop + Uniform Bubble Map)
   - Global Modals: Single Behavior UML Graph + Config Hover Tree,
                    2-Behavior Comparison Modal, Abstraction Tree Modal, Data Loader
   ========================================================================== */

if (window.cytoscape && window.cytoscapeDagre) {
  window.cytoscape.use(window.cytoscapeDagre);
}

// Helper to look up externalized strings from config/strings.py (injected as window.STRINGS)
function S(key, fallback = "") {
  if (window.STRINGS && window.STRINGS[key] !== undefined) {
    return window.STRINGS[key];
  }
  return fallback;
}

const state = {
  meta: null,
  cfgIdx: 0,
  unitFmt: "pretty", // 'pretty' | 'raw'
  activeTab: "tab-behaviors",
  activeDashboardView: "tab-regtree",
  popupBehaviorIdx: null,
  absDropdownOpen: false,

  // Regression Tree (Vista 1), Profilo Split (Vista 2), Cross-Config Tree (Vista 3)
  rtData: null,
  rtForcedRoot: "auto",
  rtMaxDepth: 3,
  rtMinLeaf: 40,
  rtMinVarRed: 5.0,
  rtExpandedPaths: new Set(),
  rtSelectedNodeId: null,
  rtPz: { tx: 0, ty: 0, scale: 1 },
  spData: null,
  spSortBy: "lift",
  ctData: null,
  ctTargetCfgIdx: null,
  ctMaxDepth: 2,
  ctExpandedPaths: new Set(),
  ctSelectedNodeId: null,
  ctPz: { tx: 0, ty: 0, scale: 1 },

  // Page 1 collapsible filter panel & KPI-range distribution
  page1FilterCollapsed: true,
  behGroupByZone: false,
  behGroupByQuadrant: false,
  behKSigma: 1.0,
  activeBehZones: ["low", "mid", "high"],
  behDistData: null,

  // Page 2 Behaviors list
  behSearch: "",
  behSortBy: "S",
  behSortDir: "desc",
  selectedBehaviorIdx: 0,
  checkedBehaviorIndices: new Set(),

  // Page 1 Situation table
  peSearch: "",
  peSortBy: "pe_idx",
  peSortDir: "asc",
  peOffset: 0,
  peLimit: 50,

  // Page 3 Visual analysis
  minJaccard: 0.25,
  focalBehaviorIdx: null,
  focalTopN: 5,
  visZonesFilter: ["low", "mid", "high"],
  quadrantFilter: "all", // 'all' | 'critical_bottleneck' | 'fast_pillar' | 'rare_anomaly' | 'fast_niche'
  visualData: null,
  visualDataKSigma: null,
  netCompareMode: false,
  netCompareSelected: [],
  netNavMode: true,
  navExcludeRedundant: true,
  netNavPath: [],
  netNavData: null,

  // Abstraction tree modal draft state
  draftCfg: [],
  draftAnchorIdx: 0,

  // Chart / Cytoscape instances
  behDistChart: null,
  pieChart: null,
  inspCy: null,
  hoverUmlCy: null,
  netCy: null,
  netHoverUmlCy: null,
  quadrantChart: null,
  compareCyList: [],
  _isRestoringHistory: false,
};

const FALLBACK_OBJECT_PALETTE = [
  { bg: "#dbeafe", border: "#2563eb", text: "#1e3a8a" },
  { bg: "#e0e7ff", border: "#4f46e5", text: "#312e81" },
  { bg: "#f3e8ff", border: "#9333ea", text: "#581c87" },
  { bg: "#fae8ff", border: "#c026d3", text: "#701a75" },
  { bg: "#fce7f3", border: "#db2777", text: "#831843" },
  { bg: "#cffafe", border: "#0891b2", text: "#164e63" },
  { bg: "#e0f2fe", border: "#0284c7", text: "#0c4a6e" },
  { bg: "#ccfbf1", border: "#0d9488", text: "#134e4a" },
  { bg: "#ede9fe", border: "#7c3aed", text: "#4c1d95" },
  { bg: "#e2e8f0", border: "#475569", text: "#1e293b" },
];

function getObjectColor(objType) {
  const key = String(objType || "").trim();
  const serverColors = state.meta && state.meta.object_colors;
  if (serverColors && serverColors[key]) {
    return serverColors[key];
  }
  const types = (state.meta && state.meta.types) || [];
  const idx = Math.max(0, types.indexOf(key));
  return FALLBACK_OBJECT_PALETTE[idx % FALLBACK_OBJECT_PALETTE.length];
}

function formatTC(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "-";
  const num = Number(val);
  if (state.unitFmt === "pretty") {
    const sign = num < 0 ? "-" : "";
    const av = Math.abs(num);
    if (av >= 86400) return `${sign}${(av / 86400).toFixed(2)} g`;
    if (av >= 3600) return `${sign}${(av / 3600).toFixed(2)} h`;
    if (av >= 60) return `${sign}${(av / 60).toFixed(1)} min`;
    return `${sign}${av.toFixed(1)} s`;
  }
  return `${num.toLocaleString("it-IT", { maximumFractionDigits: 1 })} s`;
}

function formatTCDeltaInRefUnit(deltaVal, refVal) {
  if (deltaVal === null || deltaVal === undefined || Number.isNaN(Number(deltaVal))) return "-";
  const num = Number(deltaVal);
  const sign = num > 0 ? "+" : num < 0 ? "-" : "";
  const av = Math.abs(num);
  if (state.unitFmt !== "pretty") {
    return `${sign}${av.toLocaleString("it-IT", { maximumFractionDigits: 1 })} s`;
  }
  const refAv = Math.abs(Number(refVal || 0));
  if (refAv >= 86400) return `${sign}${(av / 86400).toFixed(2)} g`;
  if (refAv >= 3600) return `${sign}${(av / 3600).toFixed(2)} h`;
  if (refAv >= 60) return `${sign}${(av / 60).toFixed(1)} min`;
  return `${sign}${av.toFixed(1)} s`;
}

// ============================================================================
// BROWSER HISTORY MANAGER (pushState / popstate)
// ============================================================================
function buildHistorySnapshot() {
  return {
    tab: state.activeTab,
    subview: state.activeDashboardView || "tab-visual",
    cfgIdx: state.cfgIdx,
    zones: [...state.activeBehZones],
    popupBeh: state.popupBehaviorIdx,
  };
}

function buildUrlHash(snap) {
  const parts = [`tab=${snap.tab}`];
  if (snap.tab === "tab-dashboard" && snap.subview) {
    parts.push(`sub=${snap.subview}`);
  }
  parts.push(`cfg=${snap.cfgIdx}`, `zones=${snap.zones.join(",")}`);
  if (snap.popupBeh !== null && snap.popupBeh !== undefined) {
    parts.push(`beh=${snap.popupBeh}`);
  }
  return `#${parts.join("&")}`;
}

function pushAppHistory() {
  if (state._isRestoringHistory) return;
  const snap = buildHistorySnapshot();
  const hash = buildUrlHash(snap);
  if (window.location.hash !== hash) {
    window.history.pushState(snap, "", hash);
  }
}

async function restoreFromHistoryState(snap) {
  if (!snap) return;
  state._isRestoringHistory = true;
  try {
    let cfgChanged = false;
    if (typeof snap.cfgIdx === "number" && snap.cfgIdx !== state.cfgIdx) {
      state.cfgIdx = snap.cfgIdx;
      updateTopbarCfgLabel();
      cfgChanged = true;
    }

    if (Array.isArray(snap.zones) && snap.zones.length > 0) {
      state.activeBehZones = [...snap.zones];
      ["low", "mid", "high"].forEach((zk) => {
        document.getElementById(`bcard-${zk}`)?.classList.toggle("active", state.activeBehZones.includes(zk));
      });
    }

    if (cfgChanged) {
      await refreshAll(false);
    } else if (state.behDistData) {
      renderBehaviorDistributionChart(state.behDistData);
      renderBehaviorsTable();
    }

    const subviewChanged = Boolean(snap.subview && snap.subview !== state.activeDashboardView);
    if (snap.subview) {
      state.activeDashboardView = snap.subview;
    }
    if (snap.tab && snap.tab !== state.activeTab) {
      switchTab(snap.tab, false);
    } else if (state.activeTab === "tab-dashboard" && subviewChanged) {
      switchDashboardView(snap.subview, false);
    }

    if (snap.popupBeh !== null && snap.popupBeh !== undefined) {
      await openBehaviorPopup(snap.popupBeh, false);
    } else {
      closeBehaviorPopup(false);
    }
  } finally {
    state._isRestoringHistory = false;
  }
}

// ============================================================================
// INITIALIZATION & METADATA
// ============================================================================
function infoIconSvg() {
  return `<svg class="info-svg-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
}

const DASHBOARD_VIEWS = [
  { id: "tab-regtree", labelKey: "dash_sub_regtree", fallback: "1. Regression Tree (TC)" },
  { id: "tab-split-profile", labelKey: "dash_sub_split_profile", fallback: "2. Profilo Split (Perché)" },
  { id: "tab-cross-tree", labelKey: "dash_sub_cross_tree", fallback: "3. Albero Cross-Config (γ')" },
  { id: "tab-hierarchy", labelKey: "dash_sub_hierarchy", fallback: "4. Gerarchia di inclusione" },
];

function renderDashboardSubnav() {
  const nav = document.getElementById("dashboard-subnav");
  if (!nav) return;
  nav.innerHTML = DASHBOARD_VIEWS.map(
    (v) => `<button type="button" class="dash-subnav-btn ${
      state.activeDashboardView === v.id ? "active" : ""
    }" data-subview="${v.id}">${S(v.labelKey, v.fallback)}</button>`
  ).join("");
  nav.querySelectorAll(".dash-subnav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchDashboardView(btn.dataset.subview, true));
  });
}

function initApp() {
  bindEvents();
  renderDashboardSubnav();
  setPage1FilterCollapsed(state.page1FilterCollapsed);
  loadMetadata().then(() => refreshAll(false)).then(() => {
    const initSnap = buildHistorySnapshot();
    window.history.replaceState(initSnap, "", buildUrlHash(initSnap));
  });

  window.addEventListener("popstate", (e) => {
    if (e.state) {
      restoreFromHistoryState(e.state);
    } else {
      closeBehaviorPopup(false);
      switchTab("tab-behaviors", false);
    }
  });
}

async function loadMetadata() {
  const res = await fetch("/api/meta");
  const data = await res.json();
  state.meta = data;

  const chipsContainer = document.getElementById("dataset-info-chips");
  if (chipsContainer) {
    const fileLabel = data.pkl_file || "Bundle";
    const peCount = Number(data.n_executions || 0).toLocaleString("it-IT");
    const evCount = Number(data.n_events || 0).toLocaleString("it-IT");
    const leadType = data.leading_type || "-";
    chipsContainer.innerHTML = `
      <span class="dataset-chip" title="File bundle: ${escapeXml(fileLabel)}">
        <span class="dataset-chip-lbl">Dataset</span>
        <strong class="dataset-chip-val dataset-chip-trunc">${escapeXml(fileLabel)}</strong>
      </span>
      <span class="dataset-chip" title="${peCount} Process Executions">
        <span class="dataset-chip-lbl">Process Executions</span>
        <strong class="dataset-chip-val">${peCount}</strong>
      </span>
      <span class="dataset-chip" title="${evCount} Eventi">
        <span class="dataset-chip-lbl">Eventi</span>
        <strong class="dataset-chip-val">${evCount}</strong>
      </span>
      <span class="dataset-chip" title="Oggetto Guida: ${escapeXml(leadType)}">
        <span class="dataset-chip-lbl">Oggetto Guida</span>
        <strong class="dataset-chip-val dataset-chip-trunc">${escapeXml(leadType)}</strong>
      </span>
    `;
  }

  document.getElementById("input-folder-path").value = data.data_dir || "";

  let firstValid = 0;
  data.configurations.forEach((c, idx) => {
    if (c.n_behaviors > 0 && data.configurations[firstValid].n_behaviors === 0) {
      firstValid = idx;
    }
  });
  state.cfgIdx = firstValid;
  updateTopbarCfgLabel();
}

function updateTopbarCfgLabel() {
  const lblEl = document.getElementById("topbar-cfg-label");
  const btnEl = document.getElementById("btn-open-abstraction-modal");
  const chipsEl = document.getElementById("topbar-cfg-chips");
  if (!state.meta || !lblEl) return;
  const c = state.meta.configurations[state.cfgIdx];
  if (!c) return;
  lblEl.textContent = `γ #${c.cfg_idx} (${c.cfg.join(",")}) · ${c.n_behaviors} Beh`;
  if (btnEl) {
    btnEl.title = `Configurazione attiva: ${c.label} — Clicca per aprire l'albero delle astrazioni`;
  }
  if (chipsEl) {
    const types = state.meta.types || [];
    const levelNames = state.meta.level_names || {};
    chipsEl.innerHTML = types
      .map((t, i) => {
        const pal = getObjectColor(t);
        const lvIdx = c.cfg[i];
        const lvName = (levelNames[t] && levelNames[t][lvIdx]) || `lv${lvIdx}`;
        return `<span class="obj-color-chip obj-color-chip-sm" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};">
          <span class="obj-color-dot" style="background:${pal.border};"></span><strong>${t}</strong> : ${lvName}
        </span>`;
      })
      .join("");
  }
}

async function refreshAll(recordHistory = false) {
  updateTopbarCfgLabel();
  state.visualData = null;
  state.rtData = null;
  state.rtForcedRoot = "auto";
  state.rtSelectedNodeId = null;
  state.spData = null;
  state.ctData = null;
  state.quadrantFilter = "all";
  document.querySelectorAll("#quadrant-filter-strip .quad-filter-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.quad === "all");
  });
  await loadBehaviorDistributionAndList();
  await loadVisualBehaviorAnalysis();
  if (state.activeTab === "tab-dashboard") {
    if (state.activeDashboardView === "tab-regtree") {
      await loadRegressionTree();
    } else if (state.activeDashboardView === "tab-split-profile") {
      await loadSplitProfile();
    } else if (state.activeDashboardView === "tab-cross-tree") {
      await loadCrossTree();
    } else if (state.activeDashboardView === "tab-hierarchy") {
      await loadInclusionHierarchy();
    }
  }
  if (state.popupBehaviorIdx !== null) {
    await openBehaviorPopup(state.popupBehaviorIdx, false);
  }
  if (recordHistory) pushAppHistory();
}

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

// ============================================================================
// PAGE 1: KPI-RANGE BEHAVIOR DISTRIBUTION CHART & 3 COHORT CARDS
// ============================================================================
async function loadBehaviorDistributionAndList() {
  const url = `/api/behavior-distribution?cfg_idx=${state.cfgIdx}&k_sigma=${state.behKSigma}`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.status !== "ok") return;

  state.behDistData = data;

  const kStr = Number(data.k_sigma).toFixed(1);
  const tailHintEl = document.getElementById("beh-tail-hint");
  if (tailHintEl) {
    tailHintEl.textContent =
      `Fascia Medi: μ ± ${kStr}σ [${formatTC(data.low_cut)} - ${formatTC(data.high_cut)}] · σ = ${formatTC(data.std)} · TC medio log: ${formatTC(data.global_pe_tc_mean)}`;
  }

  ["low", "mid", "high"].forEach((zk) => {
    const z = data.zones[zk] || { count: 0, pct: 0, avg_tc: 0, avg_support: 0 };
    const cEl = document.getElementById(`bzc-${zk}-count`);
    const tcEl = document.getElementById(`bzc-${zk}-tc`);
    const sEl = document.getElementById(`bzc-${zk}-s`);
    if (cEl) cEl.textContent = `${z.count} Behaviors (${z.pct}%)`;
    if (tcEl) tcEl.textContent = formatTC(z.avg_tc);
    if (sEl) sEl.textContent = `${z.avg_support} PE`;
  });

  renderBehaviorDistributionChart(data);
  renderBehaviorsTable();
}

function renderBehaviorDistributionChart(data) {
  const canvas = document.getElementById("beh-distribution-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const bins = data.bins || [];

  const labels = bins.map((b) => formatTC(b.center));
  const counts = bins.map((b) => b.behavior_count);
  const densityCurve = bins.map((b) => (b.kde !== undefined ? b.kde : b.gaussian));

  const bgColors = bins.map((b) => {
    const active = state.activeBehZones.includes(b.zone);
    const a = active ? 0.82 : 0.18;
    if (b.zone === "low") return `rgba(34, 197, 94, ${a})`;
    if (b.zone === "high") return `rgba(239, 68, 68, ${a})`;
    return `rgba(234, 179, 8, ${a})`;
  });

  const borderColors = bins.map((b) =>
    b.zone === "low" ? "#16a34a" : b.zone === "high" ? "#dc2626" : "#ca8a04"
  );

  const cutLinesPlugin = {
    id: "behCutLines",
    afterDraw(chart) {
      if (bins.length < 2) return;
      const { ctx: c, chartArea } = chart;
      if (!chartArea) return;

      const vMin = Number(data.min ?? 0);
      const vMax = Number(data.max ?? 0);
      const span = vMax - vMin;
      if (span <= 0) return;

      const areaW = chartArea.right - chartArea.left;
      const getX = (val) => {
        const frac = Math.max(0, Math.min(1, (val - vMin) / span));
        return chartArea.left + frac * areaW;
      };

      const lines = [
        { val: data.low_cut, color: "#16a34a", lbl: `${S("page1_chart_cut_low", "Veloci")} (-${Number(data.k_sigma).toFixed(1)}σ)`, yOff: 12 },
        { val: data.mean, color: "#0f172a", lbl: S("page1_chart_cut_mean", "TC Medio"), yOff: 25 },
        { val: data.high_cut, color: "#dc2626", lbl: `${S("page1_chart_cut_high", "Lenti")} (+${Number(data.k_sigma).toFixed(1)}σ)`, yOff: 12 },
      ];

      const xLow = getX(data.low_cut);
      const xHigh = getX(data.high_cut);
      const tooClose = (xHigh - xLow) < 85; // evita sovrapposizione etichette per k piccoli

      lines.forEach((ln) => {
        // Disegna la linea solo se ricade dentro l'intervallo visibile del grafico
        if (ln.val < vMin || ln.val > vMax) return;
        const x = getX(ln.val);
        c.save();
        c.beginPath();
        c.setLineDash([5, 4]);
        c.lineWidth = 1.8;
        c.strokeStyle = ln.color;
        c.moveTo(x, chartArea.top);
        c.lineTo(x, chartArea.bottom);
        c.stroke();

        c.fillStyle = ln.color;
        c.font = "bold 10px Inter, sans-serif";
        if (tooClose && ln.lbl.startsWith(S("page1_chart_cut_low", "Veloci"))) {
          c.textAlign = "right";
          c.fillText(ln.lbl, x - 4, chartArea.top + ln.yOff);
        } else if (tooClose && ln.lbl.startsWith(S("page1_chart_cut_high", "Lenti"))) {
          c.textAlign = "left";
          c.fillText(ln.lbl, x + 4, chartArea.top + ln.yOff);
        } else {
          c.textAlign = "center";
          c.fillText(ln.lbl, x, chartArea.top + ln.yOff);
        }
        c.restore();
      });
    },
  };

  if (state.behDistChart) state.behDistChart.destroy();

  state.behDistChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "bar",
          label: S("page1_chart_bars_label", "N° Behaviors (clicca per filtrare)"),
          data: counts,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1,
          barPercentage: 0.96,
          categoryPercentage: 0.95,
          order: 1,
        },
      ],
    },
    plugins: [cutLinesPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 120 },
      onClick: (_e, els) => {
        if (!els || !els.length) return;
        const b = bins[els[0].index];
        if (b && b.zone) {
          state.activeBehZones = [b.zone];
          ["low", "mid", "high"].forEach((zk) => {
            document.getElementById(`bcard-${zk}`)?.classList.toggle("active", state.activeBehZones.includes(zk));
          });
          renderBehaviorDistributionChart(state.behDistData);
          renderBehaviorsTable();
          pushAppHistory();
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => {
              const b = bins[items[0].dataIndex];
              return `TC Medio Behavior: ${formatTC(b.start)} — ${formatTC(b.end)}`;
            },
            afterBody: (items) => {
              const b = bins[items[0].dataIndex];
              const ids = (b.behavior_ids || []).slice(0, 8).join(", ");
              return `Supporto cumulato: ${b.support_sum} PE\nBehaviors: ${ids || "Nessuno"}\n(Clicca per aprire la Lista Behaviors di questa fascia)`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: S("page1_chart_x_axis", "Tempo di Completamento Medio del Behavior (TC)"), font: { size: 11, weight: "bold" } },
          ticks: { maxTicksLimit: 8, font: { size: 10 } },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: S("page1_chart_y_axis", "N° Behaviors"), font: { size: 11, weight: "bold" } },
          ticks: { precision: 0, font: { size: 10 } },
        },
      },
    },
  });
}

function toggleBehZone(zoneKey) {
  const idx = state.activeBehZones.indexOf(zoneKey);
  if (idx >= 0) {
    if (state.activeBehZones.length > 1) state.activeBehZones.splice(idx, 1);
  } else {
    state.activeBehZones.push(zoneKey);
  }
  ["low", "mid", "high"].forEach((zk) => {
    document.getElementById(`bcard-${zk}`)?.classList.toggle("active", state.activeBehZones.includes(zk));
  });
  if (state.behDistData) {
    renderBehaviorDistributionChart(state.behDistData);
    renderBehaviorsTable();
  }
  pushAppHistory();
}

function setPage1FilterCollapsed(collapsed) {
  state.page1FilterCollapsed = collapsed;
  const grid = document.getElementById("page1-split-grid");
  const flapBtn = document.getElementById("page1-filter-flap");
  const flapArrow = document.getElementById("page1-flap-arrow");
  const flapText = document.getElementById("page1-flap-text");

  grid?.classList.toggle("right-collapsed", collapsed);
  if (flapBtn) {
    flapBtn.setAttribute("aria-expanded", String(!collapsed));
    flapBtn.title = collapsed
      ? S("page1_flap_open_tooltip", "Clicca sull'aletta per aprire Distribuzione KPI & Filtro")
      : S("page1_flap_close_tooltip", "Clicca sull'aletta per chiudere Distribuzione KPI & Filtro");
  }
  if (flapArrow) {
    flapArrow.textContent = collapsed ? "◀" : "▶";
  }
  if (flapText) {
    flapText.textContent = collapsed
      ? S("page1_flap_open_label", "📊 Apri Distribuzione & Filtro KPI")
      : S("page1_flap_close_label", "📊 Chiudi Distribuzione & Filtro");
  }
  if (!collapsed) {
    state.behGroupByZone = true;
    const grpChk = document.getElementById("beh-group-by-zone-chk");
    if (grpChk) grpChk.checked = true;
    renderBehaviorsTable();
    setTimeout(() => {
      if (state.behDistChart) state.behDistChart.resize();
    }, 180);
  } else {
    state.behGroupByZone = false;
    state.activeBehZones = ["low", "mid", "high"];
    ["low", "mid", "high"].forEach((zk) => document.getElementById(`bcard-${zk}`)?.classList.add("active"));
    const grpChk = document.getElementById("beh-group-by-zone-chk");
    if (grpChk) grpChk.checked = false;
    if (state.behDistData) {
      renderBehaviorDistributionChart(state.behDistData);
      renderBehaviorsTable();
    }
  }
}

// ============================================================================
// PAGE 1 (LEFT): SITUATION TABLE (Sorting in PE, TC, S headers only)
// ============================================================================
function renderSituationSortArrow(colKey) {
  if (state.peSortBy !== colKey) return `<span class="header-sort-ind muted">⇅</span>`;
  return `<span class="header-sort-ind">${state.peSortDir === "asc" ? "▲" : "▼"}</span>`;
}

async function loadSituationTable() {
  const params = new URLSearchParams({
    cfg_idx: state.cfgIdx,
    kpi: "TC",
    search: state.peSearch,
    sort_by: state.peSortBy,
    sort_dir: state.peSortDir,
    offset: state.peOffset,
    limit: state.peLimit,
  });

  const res = await fetch(`/api/phase1/situation-table?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const thead = document.getElementById("situation-thead");
  const tbody = document.getElementById("situation-tbody");
  const headers = data.behavior_headers || [];

  let hHtml = `<tr>
    <th class="sticky-col-left sit-sortable-th" data-sort="pe_idx" title="Clicca per ordinare per Process Execution">
      Process Execution (PE) ${renderSituationSortArrow("pe_idx")}
    </th>`;
  headers.forEach((bh) => {
    hHtml += `<th class="sit-beh-th" data-bidx="${bh.behavior_idx}" style="cursor:pointer;" title="Clicca per aprire il Pop-up del Grafo di ${bh.id} (S = ${bh.support_global} PE)">
      <span style="text-decoration:underline;color:#1d4ed8;">${bh.id}</span> 🔍
    </th>`;
  });
  hHtml += `
    <th class="sticky-col-right-tc sit-sortable-th" data-sort="TC" title="Clicca per ordinare per Tempo di Completamento (TC)">
      TC ${renderSituationSortArrow("TC")}
    </th>
    <th class="sticky-col-right-s sit-sortable-th" data-sort="S" title="Clicca per ordinare per numero di Behaviors attivi (S)">
      S ${renderSituationSortArrow("S")}
    </th>
  </tr>`;
  thead.innerHTML = hHtml;

  // Sortable columns: PE, TC, S (NO sorting on B1..BN)
  thead.querySelectorAll(".sit-sortable-th").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort;
      if (state.peSortBy === col) {
        state.peSortDir = state.peSortDir === "asc" ? "desc" : "asc";
      } else {
        state.peSortBy = col;
        state.peSortDir = col === "pe_idx" ? "asc" : "desc";
      }
      state.peOffset = 0;
      loadSituationTable();
    });
  });

  thead.querySelectorAll(".sit-beh-th").forEach((th) => {
    th.addEventListener("click", () => {
      const bIdx = Number(th.dataset.bidx);
      openBehaviorPopup(bIdx, true);
    });
  });

  const rows = data.rows || [];
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="${headers.length + 3}" style="padding:18px;text-align:center;">Nessuna Process Execution trovata.</td></tr>`;
  } else {
    tbody.innerHTML = rows
      .map((r) => {
        const fCells = r.features
          .map((f, idx) => {
            const bIdx = headers[idx]?.behavior_idx ?? idx;
            return `<td class="${f === "Y" ? "cell-y sit-cell-click" : "cell-n"}" data-bidx="${bIdx}" style="${f === "Y" ? "cursor:pointer;" : ""}" title="${f === "Y" ? `Clicca per vedere il Behavior B${bIdx + 1}` : ""}">${f}</td>`;
          })
          .join("");
        return `<tr>
          <td class="sticky-col-left">${r.pe_id} <small class="muted-text">(${r.leading_object})</small></td>
          ${fCells}
          <td class="sticky-col-right-tc" style="font-weight:700;text-align:right;">${formatTC(r.TC)}</td>
          <td class="sticky-col-right-s" style="font-weight:700;">${r.S}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".sit-cell-click").forEach((td) => {
      td.addEventListener("click", () => {
        const bIdx = Number(td.dataset.bidx);
        openBehaviorPopup(bIdx, true);
      });
    });
  }

  const start = data.total_filtered === 0 ? 0 : data.offset + 1;
  const end = Math.min(data.offset + data.limit, data.total_filtered);
  document.getElementById("pe-pagination-info").textContent = `Mostrando ${start} - ${end} di ${data.total_filtered} Process Executions`;
  const pageNum = Math.floor(data.offset / data.limit) + 1;
  const totPages = Math.max(1, Math.ceil(data.total_filtered / data.limit));
  document.getElementById("pe-page-label").textContent = `Pag. ${pageNum} / ${totPages}`;
  document.getElementById("pe-prev-page").disabled = data.offset <= 0;
  document.getElementById("pe-next-page").disabled = data.offset + data.limit >= data.total_filtered;
}

// ============================================================================
// PAGE 2: BEHAVIORS LIST TABLE (Header sorting, standardized colors, max 2 compare)
// ============================================================================
function updateBehaviorsHeaderArrows() {
  document.querySelectorAll("#behaviors-table .sort-arrow").forEach((el) => {
    const col = el.dataset.col;
    if (col === state.behSortBy) {
      el.textContent = state.behSortDir === "desc" ? "▼" : "▲";
      el.classList.remove("muted");
    } else {
      el.textContent = "⇅";
      el.classList.add("muted");
    }
  });
}

function getActivityInitials(actRaw) {
  const words = String(actRaw || "")
    .trim()
    .split(/[\s_\-]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join("");
  }
  const single = words[0] || "EV";
  return single.slice(0, Math.min(3, single.length)).toUpperCase();
}

function topoSortDagNodes(nodes, edges) {
  if (!nodes.length) return [];
  const byId = new Map(nodes.map((n) => [n.data.id, n]));
  const inDeg = new Map(nodes.map((n) => [n.data.id, 0]));
  const adj = new Map(nodes.map((n) => [n.data.id, []]));
  edges.forEach((e) => {
    const s = e.data.source;
    const t = e.data.target;
    if (byId.has(s) && byId.has(t) && s !== t) {
      adj.get(s).push(t);
      inDeg.set(t, (inDeg.get(t) || 0) + 1);
    }
  });
  const queue = nodes.filter((n) => inDeg.get(n.data.id) === 0).map((n) => n.data.id);
  const ordered = [];
  const visited = new Set();
  while (queue.length > 0) {
    const id = queue.shift();
    if (visited.has(id)) continue;
    visited.add(id);
    ordered.push(byId.get(id));
    (adj.get(id) || []).forEach((nxt) => {
      inDeg.set(nxt, inDeg.get(nxt) - 1);
      if (inDeg.get(nxt) <= 0 && !visited.has(nxt)) queue.push(nxt);
    });
  }
  nodes.forEach((n) => {
    if (!visited.has(n.data.id)) ordered.push(n);
  });
  return ordered;
}

function buildMiniUmlInnerSvg(b, idPrefix = "t", maxCols = 5, maxRows = 3) {
  const dag = b?.dag || { nodes: [], edges: [] };
  const rawNodes = dag.nodes || [];
  const rawEdges = dag.edges || [];
  if (!rawNodes.length) {
    return { inner: "", width: 40, height: 22, defs: "" };
  }

  const byId = new Map(rawNodes.map((n) => [n.data.id, n]));
  const inDeg = new Map(rawNodes.map((n) => [n.data.id, 0]));
  const outMap = new Map(rawNodes.map((n) => [n.data.id, []]));
  const pairGroups = new Map();

  rawEdges.forEach((e) => {
    const s = e.data.source;
    const t = e.data.target;
    if (!byId.has(s) || !byId.has(t) || s === t) return;
    const key = `${s}->${t}`;
    if (!pairGroups.has(key)) {
      pairGroups.set(key, []);
      outMap.get(s).push(t);
      inDeg.set(t, (inDeg.get(t) || 0) + 1);
    }
    pairGroups.get(key).push(e);
  });

  // Compute longest-path depth from roots (column index)
  const depth = new Map();
  const roots = rawNodes.filter((n) => (inDeg.get(n.data.id) || 0) === 0).map((n) => n.data.id);
  const startIds = roots.length ? roots : [rawNodes[0].data.id];
  const q = [...startIds];
  startIds.forEach((id) => depth.set(id, 0));
  let guard = 0;
  while (q.length && guard < 200) {
    guard++;
    const u = q.shift();
    const du = depth.get(u) || 0;
    (outMap.get(u) || []).forEach((v) => {
      if ((depth.get(v) ?? -1) < du + 1) {
        depth.set(v, du + 1);
        q.push(v);
      }
    });
  }
  rawNodes.forEach((n) => {
    if (!depth.has(n.data.id)) depth.set(n.data.id, 0);
  });

  // Assign branch rows (stacked in the same column for parallel branches)
  const rowOf = new Map();
  const occupied = new Set();
  const placeBranch = (u, preferredRow) => {
    if (rowOf.has(u)) return;
    const c = depth.get(u) || 0;
    let r = preferredRow;
    while (occupied.has(`${c}:${r}`)) r++;
    rowOf.set(u, r);
    occupied.add(`${c}:${r}`);
    const kids = (outMap.get(u) || []).slice().sort((a, b2) => {
      const lenA = (outMap.get(a) || []).length;
      const lenB = (outMap.get(b2) || []).length;
      return lenB - lenA;
    });
    kids.forEach((v, idx) => placeBranch(v, r + idx));
  };
  startIds.forEach((id, i) => placeBranch(id, i));
  rawNodes.forEach((n) => {
    if (!rowOf.has(n.data.id)) placeBranch(n.data.id, 0);
  });

  const shownNodes = [];
  let hiddenCount = 0;
  rawNodes.forEach((n) => {
    const c = depth.get(n.data.id) || 0;
    const r = rowOf.get(n.data.id) || 0;
    if (c < maxCols && r < maxRows) {
      shownNodes.push(n);
    } else {
      hiddenCount++;
    }
  });

  if (!shownNodes.length) {
    return { inner: "", width: 40, height: 22, defs: "" };
  }

  const boxW = 36;
  const boxH = 20;
  const gapX = 44;
  const rowStepY = 46;
  const padX = 6;
  const padY = 6;

  const posMap = new Map();
  let maxShownCol = 0;
  let maxShownRow = 0;
  shownNodes.forEach((n) => {
    const c = depth.get(n.data.id) || 0;
    const r = rowOf.get(n.data.id) || 0;
    if (c > maxShownCol) maxShownCol = c;
    if (r > maxShownRow) maxShownRow = r;
    posMap.set(n.data.id, {
      x: padX + c * (boxW + gapX),
      y: padY + r * rowStepY,
      c,
      r,
    });
  });

  const formatRelCard = (rawCard) => {
    const s = String(rawCard || "1->1").replace("->", ":").replace("➔", ":").replace(/\s+/g, "");
    if (s.includes(":")) return s;
    return "1:1";
  };

  let edgesSvg = "";
  pairGroups.forEach((group) => {
    const sId = group[0].data.source;
    const tId = group[0].data.target;
    if (!posMap.has(sId) || !posMap.has(tId)) return;
    const sPos = posMap.get(sId);
    const tPos = posMap.get(tId);
    const x1 = sPos.x + boxW;
    const x2 = tPos.x;
    const baseY1 = sPos.y + boxH / 2;
    const baseY2 = tPos.y + boxH / 2;
    const total = group.length;

    group.forEach((e, gIdx) => {
      const ot = String(e.data.object_type || "");
      const pal = getObjectColor(ot);
      const off = total > 1 ? (gIdx - (total - 1) / 2) * 13 : 0;
      const y1 = baseY1 + off;
      const y2 = baseY2 + off;
      const cardTxt = formatRelCard(e.data.cardinality);

      let pathD = "";
      let bx = (x1 + x2) / 2;
      let by = (y1 + y2) / 2;

      if (sPos.r === tPos.r && x2 > x1) {
        pathD = `M ${x1} ${y1} L ${x2} ${y2}`;
      } else {
        const dx = Math.max(16, Math.abs(x2 - x1) * 0.45);
        pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
        bx = (x1 + x2) / 2;
        by = (y1 + y2) / 2 + (tPos.r > sPos.r ? 3 : -3);
      }

      edgesSvg += `<path d="${pathD}" fill="none" stroke="${pal.border}" stroke-width="1.6"/>`;
      edgesSvg += `<rect x="${(bx - 11.5).toFixed(1)}" y="${(by - 6).toFixed(1)}" width="23" height="12" rx="6" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.1"/>`;
      edgesSvg += `<text x="${bx.toFixed(1)}" y="${(by + 3).toFixed(1)}" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="8" font-weight="800" fill="${pal.text}">${escapeXml(cardTxt)}</text>`;
    });
  });

  let nodesSvg = "";
  shownNodes.forEach((n) => {
    const p = posMap.get(n.data.id);
    const initials = getActivityInitials(n.data.activity || n.data.label);
    nodesSvg += `
      <rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="5" fill="#1e3a8a"/>
      <text x="${p.x + boxW / 2}" y="${p.y + 13.5}" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="9.5" font-weight="800" fill="#ffffff">${escapeXml(initials)}</text>
    `;

    const allObjs = n.data.objects || [];
    const hasMoreObjs = allObjs.length > 3;
    const objs = allObjs.slice(0, 3);
    const dotSpacing = 12;
    const dotSlots = objs.length + (hasMoreObjs ? 1 : 0);
    const totalDotsW = Math.max(0, (dotSlots - 1) * dotSpacing);
    const startDotX = p.x + boxW / 2 - totalDotsW / 2;
    const dotY = p.y + boxH + 7;

    objs.forEach((obj, oIdx) => {
      const pal = getObjectColor(obj.type || "");
      const isMulti = String(obj.cardinality || "1").includes("*");
      const dx = startDotX + oIdx * dotSpacing;
      const sym = isMulti ? "*" : "1";
      const textY = isMulti ? dotY + 4 : dotY + 2.8;
      nodesSvg += `
        <circle cx="${dx}" cy="${dotY}" r="5.2" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.3"/>
        <text x="${dx}" y="${textY}" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="${isMulti ? 10 : 7.5}" font-weight="900" fill="${pal.text}">${sym}</text>
      `;
    });

    if (hasMoreObjs) {
      const mx = startDotX + objs.length * dotSpacing;
      nodesSvg += `<text x="${mx}" y="${dotY + 2.5}" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="9.5" font-weight="900" fill="#475569">…</text>`;
    }
  });

  let totalW = padX * 2 + (maxShownCol + 1) * boxW + maxShownCol * gapX;
  const totalH = padY + (maxShownRow + 1) * rowStepY - 4;
  if (hiddenCount > 0) {
    const badgeX = totalW + 2;
    const badgeY = padY + boxH / 2 + 3.5;
    nodesSvg += `<text x="${badgeX}" y="${badgeY}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="9.5" font-weight="800" fill="#475569">+${hiddenCount}</text>`;
    totalW += 26;
  }

  return {
    defs: "",
    inner: `${edgesSvg}${nodesSvg}`,
    width: totalW,
    height: totalH,
  };
}

function buildMiniUmlPreviewSvg(b, maxCols = 6, maxRows = 3) {
  const res = buildMiniUmlInnerSvg(b, "tbl", maxCols, maxRows);
  if (!res.inner) return `<span class="muted-text">-</span>`;

  return `
    <div class="beh-mini-uml-wrap" data-bidx="${b.behavior_idx}">
      <svg class="beh-mini-uml-svg" width="${res.width}" height="${res.height}" viewBox="0 0 ${res.width} ${res.height}">
        ${res.inner}
      </svg>
    </div>
  `;
}

function positionUmlHoverCard(card, targetEl, preferSide = "auto", anchorYEl = null) {
  const rect = targetEl.getBoundingClientRect();
  const yRect = (anchorYEl || targetEl).getBoundingClientRect();
  const cardW = card.offsetWidth || 560;
  const cardH = card.offsetHeight || 280;
  const margin = 12;

  let left;
  let top;
  if (preferSide === "left") {
    left = rect.left - cardW - 10;
    if (left < margin) {
      // Fallback to right of element if left doesn't fit
      const rightPos = rect.right + 10;
      left = rightPos + cardW <= window.innerWidth - margin ? rightPos : Math.max(margin, window.innerWidth - cardW - margin);
    }
    top = yRect.top + yRect.height / 2 - cardH / 2;
    top = Math.max(margin, Math.min(window.innerHeight - cardH - margin, top));
  } else {
    left = rect.left;
    if (left + cardW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - cardW - margin);
    }
    top = rect.bottom + 8;
    if (top + cardH > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - cardH - 8);
    }
  }
  card.style.left = `${Math.round(left)}px`;
  card.style.top = `${Math.round(top)}px`;
}

function findBehaviorByIdx(bIdx) {
  const idx = Number(bIdx);
  if (Number.isNaN(idx)) return null;
  const fromDist = state.behDistData?.behaviors?.find((x) => x.behavior_idx === idx);
  if (fromDist && fromDist.dag) return fromDist;
  const fromVis = state.visualData?.behaviors?.find((x) => x.behavior_idx === idx);
  if (fromVis && fromVis.dag) return fromVis;
  return fromDist || fromVis || null;
}

function showBehUmlHoverCard(b, targetEl, preferSide = "auto", anchorYEl = null) {
  const card = document.getElementById("beh-uml-hover-card");
  const cyEl = document.getElementById("hover-uml-cy");
  if (!card || !cyEl || !b || !b.dag) return;

  document.getElementById("hover-uml-id").textContent = b.id;
  const flowEl = document.getElementById("hover-uml-flow");
  if (flowEl) flowEl.textContent = "";

  card.classList.remove("hidden");
  positionUmlHoverCard(card, targetEl, preferSide, anchorYEl);

  if (state.hoverUmlCy) {
    state.hoverUmlCy.destroy();
    state.hoverUmlCy = null;
  }

  const elements = [...(b.dag.nodes || []), ...(b.dag.edges || [])];
  state.hoverUmlCy = cytoscape({
    container: cyEl,
    elements,
    userZoomingEnabled: false,
    userPanningEnabled: false,
    boxSelectionEnabled: false,
    autoungrabify: true,
    style: buildExplicitDagStylesheet([], [], true),
    layout: {
      name: "dagre",
      rankDir: "LR",
      nodeSep: 22,
      rankSep: 76,
      padding: 14,
    },
  });
  state.hoverUmlCy.fit(undefined, 14);
}

function hideBehUmlHoverCard() {
  const card = document.getElementById("beh-uml-hover-card");
  if (card) card.classList.add("hidden");
  if (state.hoverUmlCy) {
    state.hoverUmlCy.destroy();
    state.hoverUmlCy = null;
  }
}

function renderBehaviorsTable() {
  const tbody = document.getElementById("behaviors-tbody");
  if (!state.behDistData || !tbody) return;

  updateBehaviorsHeaderArrows();
  hideBehUmlHoverCard();

  const allBehs = state.behDistData.behaviors || [];
  const q = state.behSearch.trim().toLowerCase();

  let allowedByQuad = null;
  if (state.quadrantFilter && state.quadrantFilter !== "all" && state.visualData?.behaviors) {
    allowedByQuad = new Set(
      state.visualData.behaviors
        .filter((vb) => vb.quadrant === state.quadrantFilter)
        .map((vb) => vb.behavior_idx)
    );
  }

  const filtered = allBehs.filter((b) => {
    if (!state.activeBehZones.includes(b.zone)) return false;
    if (allowedByQuad && !allowedByQuad.has(b.behavior_idx)) return false;
    if (q) {
      const matchId = b.id.toLowerCase().includes(q);
      const matchFlow = b.short_flow.toLowerCase().includes(q);
      const chipsText = (b.object_chips || [])
        .map((c) => `${c.type || ""} ${c.display || ""}`)
        .join(" ")
        .toLowerCase();
      const matchObj = (b.objects_involved || []).join(" ").toLowerCase().includes(q) || chipsText.includes(q);
      if (!matchId && !matchFlow && !matchObj) return false;
    }
    return true;
  });

  const mult = state.behSortDir === "desc" ? -1 : 1;
  filtered.sort((a, b) => {
    if (state.behSortBy === "id") return mult * (a.behavior_idx - b.behavior_idx);
    if (state.behSortBy === "TC") return mult * (a.TC - b.TC);
    if (state.behSortBy === "TC_comp") return mult * (a.TC_comp - b.TC_comp);
    if (state.behSortBy === "improvement") return mult * (a.improvement - b.improvement);
    return mult * (a.S - b.S);
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:22px;">${STRINGS.page2_empty_filtered}</td></tr>`;
    return;
  }

  const behMap = new Map(allBehs.map((b) => [b.behavior_idx, b]));
  const limitReached = state.checkedBehaviorIndices.size >= 2;

  const renderBehaviorRowHtml = (b) => {
    const isSel = b.behavior_idx === state.selectedBehaviorIdx;
    const isChk = state.checkedBehaviorIndices.has(b.behavior_idx);
    const disableChk = limitReached && !isChk;
    const sBarW = Math.min(100, Math.max(0, Math.round(Number(b.support_pct) || 0)));
    const showZoneBadge = !state.page1FilterCollapsed || state.behGroupByZone;
    const zBadge = !showZoneBadge
      ? ""
      : b.zone === "low"
      ? `<span class="band-val low">🟢 Veloce</span>`
      : b.zone === "high"
      ? `<span class="band-val high">🔴 Lento</span>`
      : `<span class="band-val mid">🟡 Medio</span>`;

    const rawChips =
      Array.isArray(b.object_chips) && b.object_chips.length > 0
        ? b.object_chips
        : (b.objects_involved || []).map((o) => ({ type: o, display: o }));

    const objs = rawChips
      .map((chip) => {
        const objType = chip.type || chip.display || "";
        const disp = chip.display || objType;
        const pal = getObjectColor(objType);
        return `<span class="obj-color-chip" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};">
          <span class="obj-color-dot" style="background:${pal.border};"></span>${escapeXml(disp)}
        </span>`;
      })
      .join("");

    const imp = b.improvement;
    const impHtml =
      imp > 0
        ? `<span class="pos-imp">⚡ Velocizza (+${formatTC(imp)})</span>`
        : imp < 0
        ? `<span class="neg-imp">🐢 Rallenta (${formatTC(imp)})</span>`
        : `<span class="muted-text">Neutro</span>`;

    return `<tr class="${isSel ? "selected-row" : ""}" data-bidx="${b.behavior_idx}">
      <td style="text-align:center;" class="chk-cell">
        <input type="checkbox" class="beh-chk" data-bidx="${b.behavior_idx}" ${isChk ? "checked" : ""} ${
          disableChk ? 'disabled title="Puoi confrontare massimo 2 Behaviors alla volta"' : ""
        } />
      </td>
      <td>
        <div class="beh-cell-main">
          <div class="beh-cell-id-zone">
            <span class="beh-id-badge">${b.id}</span>
            ${zBadge}
          </div>
          <div class="beh-preview-inline">
            ${buildMiniUmlPreviewSvg(b)}
          </div>
        </div>
      </td>
      <td>
        <div class="supp-bar-wrap">
          <div style="display:flex;justify-content:space-between;font-size:12px;">
            <strong>${b.S} PE</strong>
            <span class="muted-text">${b.support_pct}%</span>
          </div>
          <div class="supp-bar-track"><div class="supp-bar-fill" style="width:${sBarW}%;"></div></div>
        </div>
      </td>
      <td style="font-weight:700;">${formatTC(b.TC)}</td>
      <td class="muted-text">${formatTC(b.TC_comp)}</td>
      <td>${impHtml}</td>
    </tr>`;
  };

  if (state.behGroupByQuadrant && state.visualData?.behaviors) {
    const quadByIdx = new Map(state.visualData.behaviors.map((vb) => [vb.behavior_idx, vb.quadrant]));
    const quadMeta = [
      { key: "critical_bottleneck", title: "🚨 Colli di Bottiglia Critici", desc: "Frequenti & Lenti" },
      { key: "fast_pillar", title: "🚀 Pilastri Veloci", desc: "Frequenti & Rapidi" },
      { key: "rare_anomaly", title: "⚠️ Anomalie Lente", desc: "Rari & Lenti" },
      { key: "fast_niche", title: "💡 Rapidi Rari", desc: "Rari & Rapidi" },
    ];
    const groupedHtml = [];
    quadMeta.forEach((qm) => {
      if (state.quadrantFilter !== "all" && state.quadrantFilter !== qm.key) return;
      const rows = filtered.filter((b) => quadByIdx.get(b.behavior_idx) === qm.key);
      const avgTc = rows.length ? rows.reduce((acc, r) => acc + (Number(r.TC) || 0), 0) / rows.length : null;
      const avgS = rows.length ? rows.reduce((acc, r) => acc + (Number(r.S) || 0), 0) / rows.length : null;
      const statsTxt = rows.length
        ? `TC medio: ${formatTC(avgTc)} · Supporto medio: ${avgS.toFixed(1)} PE`
        : qm.desc;
      groupedHtml.push(`
        <tr class="beh-group-header-row beh-group-quad-${qm.key}">
          <td colspan="6">
            <div class="beh-group-header-inner">
              <strong>${qm.title} (${rows.length})</strong>
              <span class="beh-group-range">${statsTxt}</span>
            </div>
          </td>
        </tr>
      `);
      if (!rows.length) {
        groupedHtml.push(`
          <tr class="beh-group-empty-row">
            <td colspan="6">Nessun behavior in questo quadrante</td>
          </tr>
        `);
      } else {
        groupedHtml.push(rows.map(renderBehaviorRowHtml).join(""));
      }
    });
    tbody.innerHTML = groupedHtml.join("");
  } else if (state.behGroupByZone) {
    const d = state.behDistData;
    const zoneMeta = {
      low: { title: "🟢 Veloci", range: `< ${formatTC(d.low_cut)}` },
      mid: { title: "🟡 Medi", range: `${formatTC(d.low_cut)} – ${formatTC(d.high_cut)}` },
      high: { title: "🔴 Lenti", range: `> ${formatTC(d.high_cut)}` },
    };
    const groupedHtml = [];
    ["low", "mid", "high"].forEach((z) => {
      if (!state.activeBehZones.includes(z)) return;
      const rows = filtered.filter((b) => b.zone === z);
      const zm = zoneMeta[z];
      groupedHtml.push(`
        <tr class="beh-group-header-row beh-group-${z}">
          <td colspan="6">
            <div class="beh-group-header-inner">
              <strong>${zm.title} (${rows.length})</strong>
              <span class="beh-group-range">Intervallo TC: ${zm.range}</span>
            </div>
          </td>
        </tr>
      `);
      if (!rows.length) {
        groupedHtml.push(`
          <tr class="beh-group-empty-row">
            <td colspan="6">Nessun behavior in questa fascia con la soglia attuale (${Number(d.k_sigma || state.behKSigma).toFixed(1)}σ)</td>
          </tr>
        `);
      } else {
        groupedHtml.push(rows.map(renderBehaviorRowHtml).join(""));
      }
    });
    tbody.innerHTML = groupedHtml.join("");
  } else {
    tbody.innerHTML = filtered.map(renderBehaviorRowHtml).join("");
  }

  tbody.querySelectorAll(".beh-mini-uml-wrap").forEach((wrap) => {
    wrap.addEventListener("mouseenter", () => {
      const bIdx = Number(wrap.dataset.bidx);
      const beh = behMap.get(bIdx);
      if (beh) showBehUmlHoverCard(beh, wrap);
    });
    wrap.addEventListener("mouseleave", () => {
      hideBehUmlHoverCard();
    });
  });

  tbody.querySelectorAll("tr[data-bidx]").forEach((tr) => {
    tr.addEventListener("click", (e) => {
      if (e.target.classList.contains("beh-chk") || e.target.closest(".chk-cell")) return;
      const bIdx = Number(tr.dataset.bidx);
      openBehaviorPopup(bIdx, true);
    });
  });

  tbody.querySelectorAll(".beh-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      const bIdx = Number(chk.dataset.bidx);
      if (chk.checked) {
        if (state.checkedBehaviorIndices.size < 2) {
          state.checkedBehaviorIndices.add(bIdx);
        } else {
          chk.checked = false;
        }
      } else {
        state.checkedBehaviorIndices.delete(bIdx);
      }
      updateCompareBtn();
      renderBehaviorsTable();
    });
  });
}

function updateCompareBtn() {
  const cnt = state.checkedBehaviorIndices.size;
  const cntEl = document.getElementById("compare-count");
  const btnEl = document.getElementById("btn-open-compare");
  if (cntEl) cntEl.textContent = cnt;
  if (btnEl) btnEl.disabled = cnt !== 2;
}

// ============================================================================
// POP-UP MODAL: SINGLE BEHAVIOR GRAPH (UML Class Style + Hover Config Tree)
// ============================================================================
async function openBehaviorPopup(behaviorIdx, recordHistory = true, overrideCfgIdx = null) {
  const targetCfgIdx = overrideCfgIdx !== null && overrideCfgIdx !== undefined ? Number(overrideCfgIdx) : state.cfgIdx;
  if (targetCfgIdx === state.cfgIdx) {
    state.selectedBehaviorIdx = behaviorIdx;
  }
  state.popupBehaviorIdx = behaviorIdx;

  const modal = document.getElementById("behavior-popup-modal");
  modal.classList.remove("hidden");

  renderBehaviorsTable();

  const res = await fetch(`/api/phase3/behavior/${targetCfgIdx}/${behaviorIdx}?kpi=TC&threshold_pct=5`);
  if (!res.ok) return;
  const data = await res.json();
  if (data.status !== "ok") return;

  document.getElementById("insp-badge-id").textContent = data.id;
  document.querySelectorAll(".b-ref").forEach((el) => (el.textContent = data.id));

  // Standardized colored chips + full configuration tree hover popover
  const cfgObj = state.meta && state.meta.configurations[targetCfgIdx];
  const types = (state.meta && state.meta.types) || [];
  const levelNames = (state.meta && state.meta.level_names) || {};
  if (cfgObj) {
    document.getElementById("insp-cfg-pill-text").textContent = `Config γ #${cfgObj.cfg_idx} (${cfgObj.cfg.join(",")})`;
    document.getElementById("insp-cfg-object-chips").innerHTML = types
      .map((t, i) => {
        const pal = getObjectColor(t);
        const lvIdx = cfgObj.cfg[i];
        const lvName = (levelNames[t] && levelNames[t][lvIdx]) || `lv${lvIdx}`;
        return `<span class="obj-color-chip obj-color-chip-sm" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};">
          <span class="obj-color-dot" style="background:${pal.border};"></span><strong>${t}</strong>: ${lvName}
        </span>`;
      })
      .join("");

    const popEl = document.getElementById("insp-cfg-tree-popover");
    if (popEl) {
      popEl.innerHTML = `
        <div class="cfg-tree-pop-title">🎛️ Gerarchia Configurazione Attiva (γ #${cfgObj.cfg_idx})</div>
        <div class="cfg-tree-pop-body">${buildConfigTreeHtml(cfgObj.cfg, false)}</div>
      `;
    }
  }

  const gs = data.global_stats;
  document.getElementById("insp-val-s").textContent = `${gs.S} PE (${gs.support_pct}%)`;
  document.getElementById("insp-val-tc").textContent = formatTC(gs.TC);
  document.getElementById("insp-val-tc-comp").textContent = formatTC(gs.TC_comp);

  const impEl = document.getElementById("insp-val-imp");
  impEl.textContent = (gs.improvement > 0 ? "+" : "") + formatTC(gs.improvement);
  impEl.className = "insp-kpi-val " + (gs.improvement > 0 ? "pos-imp" : gs.improvement < 0 ? "neg-imp" : "");

  const container = document.getElementById("insp-cy");
  if (state.inspCy) state.inspCy.destroy();
  state.inspCy = renderExplicitDagCytoscape(container, data.dag);

  setTimeout(() => {
    if (state.inspCy) {
      state.inspCy.resize();
      state.inspCy.fit(undefined, 24);
    }
  }, 60);

  const stepsEl = document.getElementById("insp-steps-explanation");
  if (stepsEl) {
    const narrative = data.description && data.description.narrative_html;
    if (narrative) {
      stepsEl.innerHTML = `<div class="insp-narrative-text">${narrative}</div>`;
    } else {
      stepsEl.innerHTML = `<div class="insp-narrative-text muted-text">Nessuna descrizione disponibile.</div>`;
    }
  }

  // Render exact 100% subset / superset inclusion relations in 2 side-by-side columns
  const incBox = document.getElementById("insp-inclusions-box");
  const equivEl = document.getElementById("insp-equiv-links");
  const inc = data.inclusions || {};
  const incIn = inc.included_in || [];
  const contains = inc.contains || [];
  const equivOthers = incIn.filter((x) => x.is_equivalent);

  if (equivEl) {
    if (equivOthers.length) {
      equivEl.innerHTML = `<span class="insp-equiv-lbl">Equivalente (⇔):</span>${equivOthers
        .map(
          (x) =>
            `<button type="button" class="insp-equiv-btn" data-bidx="${x.behavior_idx}" title="Passa al dettaglio di ${escapeXml(x.id)}">${escapeXml(x.id)}</button>`
        )
        .join("")}`;
      equivEl.classList.remove("hidden");
      equivEl.querySelectorAll(".insp-equiv-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          openBehaviorPopup(Number(btn.dataset.bidx), true);
        });
      });
    } else {
      equivEl.innerHTML = "";
      equivEl.classList.add("hidden");
    }
  }

  if (incBox) {
    const currId = data.id;
    const renderColList = (list, isSup) => {
      if (!list.length) {
        return `<div class="inc-empty-msg">${S("modal_beh_inclusions_empty", "Nessuna relazione di inclusione")}</div>`;
      }
      return list
        .map((x) => {
          const denom = isSup ? x.S : data.global_stats.S;
          const pctVal = isSup ? x.share_of_other_pct : x.share_of_curr_pct;
          const eqTag = x.is_equivalent ? `<span class="inc-eq-badge" title="Equivalente (stesse PE)">⇔</span>` : "";
          return `<div class="inc-chip-row">
            <button type="button" class="inc-chip-id" data-bidx="${x.behavior_idx}" title="Apri dettaglio ${x.id}"><strong>${x.id}</strong>${eqTag}</button>
            <span class="inc-chip-stats">${x.inter}/${denom} PE · <strong>${pctVal}%</strong></span>
            <button type="button" class="btn btn-xs inc-pill-cmp" data-bidx="${x.behavior_idx}" title="Confronta ${currId} e ${x.id}">Confronta</button>
          </div>`;
        })
        .join("");
    };

    incBox.innerHTML = `
      <div class="inc-box-title">Relazioni di Inclusione</div>
      <div class="inc-two-col-grid">
        <div class="inc-col">
          <div class="inc-col-head">Contenuto in <span class="inc-col-sub">(${currId} ⇒ sovra-behavior · ${incIn.length})</span></div>
          <div class="inc-col-list">${renderColList(incIn, true)}</div>
        </div>
        <div class="inc-col">
          <div class="inc-col-head">Contiene <span class="inc-col-sub">(sotto-behavior ⇒ ${currId} · ${contains.length})</span></div>
          <div class="inc-col-list">${renderColList(contains, false)}</div>
        </div>
      </div>
    `;
    incBox.classList.remove("hidden");

    incBox.querySelectorAll(".inc-chip-id").forEach((btn) => {
      btn.addEventListener("click", () => {
        openBehaviorPopup(Number(btn.dataset.bidx), true);
      });
    });
    incBox.querySelectorAll(".inc-pill-cmp").forEach((btn) => {
      btn.addEventListener("click", () => {
        const otherIdx = Number(btn.dataset.bidx);
        closeBehaviorPopup(false);
        runBehaviorComparison([data.behavior_idx, otherIdx]);
      });
    });
  }

  if (recordHistory) {
    pushAppHistory();
  }
}

function closeBehaviorPopup(recordHistory = true) {
  const wasOpen = state.popupBehaviorIdx !== null;
  state.popupBehaviorIdx = null;
  document.getElementById("behavior-popup-modal")?.classList.add("hidden");
  if (wasOpen && recordHistory) {
    pushAppHistory();
  }
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildUmlClassNodeSvg(ele, sharedSet, exclSet, compact = false) {
  const actRaw = String(ele.data("activity") || ele.data("label") || "EVENTO");
  const actTitle = actRaw.toUpperCase();
  const objs = ele.data("objects") || [];
  const rows = objs.length > 0 ? objs : [{ type: "nessun oggetto", cardinality: "-" }];

  let headerBg = "#1e40af";
  let cardBorder = "#1d4ed8";
  if (exclSet.has(actRaw)) {
    headerBg = "#d97706";
    cardBorder = "#b45309";
  } else if (sharedSet.has(actRaw)) {
    headerBg = "#15803d";
    cardBorder = "#166534";
  }

  const maxObjLen = Math.max(...rows.map((o) => String(o.display || o.type || "").length), 8);
  const w = compact
    ? Math.max(168, Math.min(248, Math.max(actTitle.length * 6.8 + 24, maxObjLen * 5.9 + 96)))
    : Math.max(220, Math.min(335, Math.max(actTitle.length * 8.5 + 32, maxObjLen * 7.3 + 128)));
  const headerH = compact ? 26 : 34;
  const rowH = compact ? 21 : 27;
  const padBottom = compact ? 4 : 6;
  const h = headerH + rows.length * rowH + padBottom;

  const titleFontSize = compact ? 10 : 12.5;
  const titleY = compact ? 16.5 : 22;
  const objFontSize = compact ? 9.5 : 11.5;
  const cardFontSize = compact ? 8.5 : 10.5;
  const cardW = compact ? 58 : 72;
  const cardRightPad = compact ? 66 : 82;

  let rowsSvg = "";
  rows.forEach((obj, i) => {
    const ry = headerH + i * rowH;
    const oType = String(obj.type || "");
    const oDisp = String(obj.display || oType || "");
    const card = String(obj.cardinality || "1");
    const isMulti = card.includes("*");
    const cardText = card === "-" ? "-" : isMulti ? "molti (*)" : "singolo (1)";
    const pal = getObjectColor(oType);

    const sepLine =
      i > 0 ? `<line x1="8" y1="${ry}" x2="${w - 8}" y2="${ry}" stroke="#e2e8f0" stroke-width="1"/>` : "";

    const pillW = Math.min(w - (cardRightPad + 14), Math.max(compact ? 46 : 58, oDisp.length * (compact ? 5.8 : 7.1) + 20));
    const pillH = compact ? 15 : 19;
    const pillY = ry + (compact ? 3 : 4);
    const dotR = compact ? 3 : 3.8;
    const dotY = ry + rowH / 2;
    const textY = ry + (compact ? 13.5 : 17.5);
    rowsSvg += `
      ${sepLine}
      <rect x="8" y="${pillY}" width="${pillW}" height="${pillH}" rx="4.5" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.3"/>
      <circle cx="16" cy="${dotY}" r="${dotR}" fill="${pal.border}"/>
      <text x="23" y="${textY}" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="${objFontSize}" font-weight="700" fill="${pal.text}">${escapeXml(oDisp)}</text>
      <rect x="${w - cardRightPad}" y="${pillY}" width="${cardW}" height="${pillH}" rx="4" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1"/>
      <text x="${w - cardRightPad + cardW / 2}" y="${textY}" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="${cardFontSize}" font-weight="700" fill="#334155">${escapeXml(cardText)}</text>
    `;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="8" fill="#ffffff" stroke="${cardBorder}" stroke-width="2.5"/>
    <path d="M 1.5 9.5 Q 1.5 1.5 9.5 1.5 L ${w - 9.5} 1.5 Q ${w - 1.5} 1.5 ${w - 1.5} 9.5 L ${w - 1.5} ${headerH} L 1.5 ${headerH} Z" fill="${headerBg}"/>
    <text x="${w / 2}" y="${titleY}" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="${titleFontSize}" font-weight="800" fill="#ffffff" letter-spacing="0.4">${escapeXml(actTitle)}</text>
    <line x1="1.5" y1="${headerH}" x2="${w - 1.5}" y2="${headerH}" stroke="${cardBorder}" stroke-width="2"/>
    ${rowsSvg}
  </svg>`;

  return {
    uri: "data:image/svg+xml;utf8," + encodeURIComponent(svg),
    width: w,
    height: h,
  };
}

function buildExplicitDagStylesheet(sharedActs = [], exclActs = [], compact = false) {
  const sharedSet = new Set(sharedActs);
  const exclSet = new Set(exclActs);

  return [
    {
      selector: "node",
      style: {
        shape: "round-rectangle",
        label: "",
        width: (ele) => {
          if (!ele.scratch("_umlSvg")) {
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet, compact));
          }
          return ele.scratch("_umlSvg").width;
        },
        height: (ele) => {
          if (!ele.scratch("_umlSvg")) {
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet, compact));
          }
          return ele.scratch("_umlSvg").height;
        },
        "background-image": (ele) => {
          if (!ele.scratch("_umlSvg")) {
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet, compact));
          }
          return ele.scratch("_umlSvg").uri;
        },
        "background-fit": "contain",
        "background-opacity": 0,
        "border-width": 0,
      },
    },
    {
      selector: "edge",
      style: {
        "curve-style": "bezier",
        "control-point-step-size": compact ? 42 : 54,
        "target-arrow-shape": "triangle",
        "arrow-scale": compact ? 1.0 : 1.15,
        label: compact
          ? (ele) => {
              const raw = String(ele.data("label") || "");
              const m = raw.match(/\[[^\]]+\]/);
              if (m) return m[0];
              const card = ele.data("cardinality");
              return card ? `[${card}]` : raw;
            }
          : "data(label)",
        "font-size": compact ? "9.5px" : "11px",
        "font-weight": "bold",
        color: (ele) => getObjectColor(ele.data("object_type")).text,
        "text-background-color": (ele) => getObjectColor(ele.data("object_type")).bg,
        "text-background-opacity": 0.96,
        "text-background-padding": "4px",
        "text-border-color": (ele) => getObjectColor(ele.data("object_type")).border,
        "text-border-width": 1.4,
        "text-border-opacity": 0.95,
        width: (ele) => (ele.data("variable_arc") ? 3.5 : 2.3),
        "line-color": (ele) => getObjectColor(ele.data("object_type")).border,
        "target-arrow-color": (ele) => getObjectColor(ele.data("object_type")).border,
      },
    },
  ];
}

function attachZoomToolbar(wrapperEl, cy) {
  if (!wrapperEl) return;
  const old = wrapperEl.querySelector(".cy-zoom-toolbar");
  if (old) old.remove();

  const bar = document.createElement("div");
  bar.className = "cy-zoom-toolbar";
  bar.innerHTML = `
    <button type="button" class="btn btn-xs" data-act="in" title="Ingrandisci Grafo">➕</button>
    <button type="button" class="btn btn-xs" data-act="out" title="Rimpicciolisci Grafo">➖</button>
    <button type="button" class="btn btn-xs btn-primary" data-act="fit" title="Ricentra e adatta tutto il Grafo">🎯 Ricentra</button>
  `;
  wrapperEl.style.position = "relative";
  wrapperEl.appendChild(bar);

  bar.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const act = btn.dataset.act;
      const w = cy.width() / 2;
      const h = cy.height() / 2;
      if (act === "in") {
        cy.zoom({ level: Math.min(cy.maxZoom(), cy.zoom() * 1.25), renderedPosition: { x: w, y: h } });
      } else if (act === "out") {
        cy.zoom({ level: Math.max(cy.minZoom(), cy.zoom() / 1.25), renderedPosition: { x: w, y: h } });
      } else {
        cy.fit(undefined, 28);
      }
    });
  });
}

function renderExplicitDagCytoscape(container, dagData, sharedActs = [], exclActs = []) {
  const elements = [...(dagData.nodes || []), ...(dagData.edges || [])];
  const cy = cytoscape({
    container,
    elements,
    style: buildExplicitDagStylesheet(sharedActs, exclActs),
    userZoomingEnabled: false,
    userPanningEnabled: true,
    minZoom: 0.35,
    maxZoom: 2.2,
    layout: {
      name: window.cytoscapeDagre ? "dagre" : "breadthfirst",
      rankDir: "LR",
      nodeSep: 70,
      rankSep: 185,
      edgeSep: 35,
      padding: 28,
    },
  });

  const toolbarHost = container.classList.contains("compare-cy-box")
    ? container
    : container.parentElement || container;
  attachZoomToolbar(toolbarHost, cy);
  return cy;
}

function renderMiniDonut(data) {
  const ctx = document.getElementById("detail-pie-chart").getContext("2d");
  if (state.pieChart) state.pieChart.destroy();
  const pz = data.pie_zones;

  state.pieChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: ["TC Basso", "TC Medio", "TC Alto"],
      datasets: [
        {
          data: [pz.low.count, pz.mid.count, pz.high.count],
          backgroundColor: ["#22c55e", "#eab308", "#ef4444"],
          borderColor: "#ffffff",
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "74%",
      plugins: { legend: { display: false } },
    },
  });

  document.getElementById("det-ring-legend").innerHTML = `
    <div>🟢 TC Basso: <strong>${pz.low.pct}%</strong> (${pz.low.count})</div>
    <div>🟡 TC Medio: <strong>${pz.mid.pct}%</strong> (${pz.mid.count})</div>
    <div>🔴 TC Alto: <strong>${pz.high.pct}%</strong> (${pz.high.count})</div>
  `;
}

// ============================================================================
// POP-UP MODAL 2: SIDE-BY-SIDE COMPARISON OF 2 BEHAVIORS
// ============================================================================
async function runBehaviorComparison(overrideIndices = null, otherCfgIdx = null) {
  const ids = overrideIndices ? overrideIndices.slice(0, 2) : Array.from(state.checkedBehaviorIndices).slice(0, 2);
  if (ids.length !== 2) return;

  const cfgBParam = otherCfgIdx !== null && otherCfgIdx !== undefined ? `&cfg_b=${otherCfgIdx}` : "";
  const res = await fetch(`/api/phase3/compare?cfg_idx=${state.cfgIdx}&kpi=TC&ids=${ids.join(",")}${cfgBParam}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const modal = document.getElementById("compare-popup-modal");
  modal.classList.remove("hidden");

  const ov = data.overlap || {};
  const m = ov.matrix || {};
  const st = ov.structural || {};
  const matrixSection = document.getElementById("compare-matrix-section");

  if (matrixSection && data.items.length === 2) {
    const itemA = data.items[0];
    const itemB = data.items[1];
    const labelA = otherCfgIdx !== null && otherCfgIdx !== undefined ? `${itemA.id} (γ#${itemA.cfg_idx})` : itemA.id;
    const labelB = otherCfgIdx !== null && otherCfgIdx !== undefined ? `${itemB.id} (γ#${itemB.cfg_idx})` : itemB.id;
    const total = Math.max(1, m.total_pe || 1);
    const pct = (n) => `${((100 * (n || 0)) / total).toFixed(1)}%`;

    let impChip = "";
    if (m.implication === "equivalent") {
      impChip = `<span class="venn-imp-badge equiv"><strong>${labelA} ⇔ ${labelB}</strong> · Stesso insieme di PE (100%)</span>`;
    } else if (m.implication === "a_implies_b") {
      impChip = `<span class="venn-imp-badge subset"><strong>${labelA} ⇒ ${labelB}</strong> · Ogni volta che compare ${labelA}, compare anche ${labelB} (100% incluso)</span>`;
    } else if (m.implication === "b_implies_a") {
      impChip = `<span class="venn-imp-badge subset"><strong>${labelB} ⇒ ${labelA}</strong> · Ogni volta che compare ${labelB}, compare anche ${labelA} (100% incluso)</span>`;
    } else if (m.implication === "disjoint") {
      impChip = `<span class="venn-imp-badge disjoint"><strong>${labelA} ∩ ${labelB} = ∅</strong> · Disgiunti</span>`;
    }

    const deltaVal = m.delta_tc_shared_vs_excl;
    let deltaHtml = `<span class="muted-text">—</span>`;
    if (deltaVal !== null && deltaVal !== undefined) {
      const sign = deltaVal > 0 ? "+" : "";
      const cls = deltaVal > 0 ? "pos-imp" : deltaVal < 0 ? "neg-imp" : "muted-text";
      deltaHtml = `<span class="${cls}">${sign}${formatTC(deltaVal)}</span>`;
    }

    const sharedChips = (st.shared_activities || [])
      .map((a) => `<span class="cmp-act-chip shared">${escapeXml(a)}</span>`)
      .join("");
    const addedA = (st.added_in_a || [])
      .map((a) => `<span class="cmp-act-chip excl">+${itemA.id}: ${escapeXml(a)}</span>`)
      .join("");
    const addedB = (st.added_in_b || [])
      .map((a) => `<span class="cmp-act-chip excl">+${itemB.id}: ${escapeXml(a)}</span>`)
      .join("");

    const zeroAB = m.pe_only_a === 0 && m.pe_both > 0;
    const zeroBA = m.pe_only_b === 0 && m.pe_both > 0;

    matrixSection.innerHTML = `
      <div class="cmp-top-layout">
        <div class="cmp-matrix-wrap">
          <table class="cmp-matrix-table">
            <thead>
              <tr>
                <th>PE (${total})</th>
                <th>${escapeXml(labelB)} = Y</th>
                <th>${escapeXml(labelB)} = N</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>${escapeXml(labelA)} = Y</th>
                <td class="cmp-cell-both"><strong>${m.pe_both ?? 0}</strong><span>${pct(m.pe_both)}</span></td>
                <td class="${zeroAB ? "cmp-zero-proof" : ""}"><strong>${m.pe_only_a ?? 0}</strong><span>${pct(m.pe_only_a)}</span></td>
              </tr>
              <tr>
                <th>${escapeXml(labelA)} = N</th>
                <td class="${zeroBA ? "cmp-zero-proof" : ""}"><strong>${m.pe_only_b ?? 0}</strong><span>${pct(m.pe_only_b)}</span></td>
                <td class="cmp-cell-neither"><strong>${m.pe_neither ?? 0}</strong><span>${pct(m.pe_neither)}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="cmp-right-summary">
          <div class="cmp-summary-head">
            <span class="cmp-summary-title">${S("modal_cmp_overlap_prefix", "Sovrapposizione tra behavior")} · <strong>${ov.pe_co_occurrence_count} PE</strong> in comune (Jaccard <strong>${ov.pe_jaccard_pct}%</strong>)</span>
            ${impChip}
          </div>
          <div class="cmp-kpi-trio">
            <div class="cmp-mini-kpi">
              <span class="cmp-mini-kpi-lbl">Jaccard</span>
              <strong class="cmp-mini-kpi-val">${ov.pe_jaccard_pct}%</strong>
            </div>
            <div class="cmp-mini-kpi">
              <span class="cmp-mini-kpi-lbl">PE in comune</span>
              <strong class="cmp-mini-kpi-val">${ov.pe_co_occurrence_count} PE</strong>
            </div>
            <div class="cmp-mini-kpi" title="Differenza tra il TC medio delle PE con solo ${m.broader_id || "il behavior più ampio"} e il TC medio delle PE condivise (positivo = più veloce quando condivisi)">
              <span class="cmp-mini-kpi-lbl">Δ TC condiviso vs esclusivo</span>
              <strong class="cmp-mini-kpi-val">${deltaHtml}</strong>
            </div>
          </div>
          <div class="cmp-struct-box">
            <div class="cmp-struct-title"><strong>Confronto strutturale:</strong> ${escapeXml(st.label || S("modal_cmp_structural_none", "Nessuna relazione strutturale"))}</div>
            <div class="cmp-struct-chips">
              ${sharedChips || `<span class="muted-text">Nessuna attività in comune</span>`}
              ${addedA}${addedB}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  state.compareCyList.forEach((cy) => cy.destroy());
  state.compareCyList = [];

  const grid = document.getElementById("compare-grid");
  grid.innerHTML = data.items
    .map(
      (item, idx) => `
      <div class="compare-item-card">
        <div class="compare-item-header compare-item-header-clean">
          <span class="beh-id-badge">${item.id}${otherCfgIdx !== null && otherCfgIdx !== undefined ? ` · γ #${item.cfg_idx}` : ""}</span>
          <div class="cmp-card-kpi-strip">
            <div class="cmp-card-kpi"><span>S</span><strong>${item.global_stats.S} PE (${item.global_stats.support_pct}%)</strong></div>
            <div class="cmp-card-kpi"><span>TC</span><strong>${formatTC(item.global_stats.TC)}</strong></div>
            <div class="cmp-card-kpi"><span><span class="kpi-overline">TC</span> &minus; TC</span><strong class="${
              item.global_stats.improvement >= 0 ? "pos-imp" : "neg-imp"
            }">${item.global_stats.improvement > 0 ? "+" : ""}${formatTC(item.global_stats.improvement)}</strong></div>
          </div>
        </div>
        <div class="compare-cy-box" id="cmp-cy-${idx}"></div>
      </div>`
    )
    .join("");

  setTimeout(() => {
    data.items.forEach((item, idx) => {
      const box = document.getElementById(`cmp-cy-${idx}`);
      if (!box) return;
      const cy = renderExplicitDagCytoscape(
        box,
        item.dag,
        item.comparison_highlights.shared_activities,
        item.comparison_highlights.exclusive_activities
      );
      cy.resize();
      cy.fit(undefined, 22);
      state.compareCyList.push(cy);
    });
  }, 40);
}

function closeCompareModal() {
  document.getElementById("compare-popup-modal")?.classList.add("hidden");
  state.compareCyList.forEach((cy) => cy.destroy());
  state.compareCyList = [];
}

// ============================================================================
// PAGE 3: VISUAL BEHAVIOR ANALYSIS (Focal Ego-Network Top/Flop + Uniform Bubbles)
// ============================================================================
async function loadVisualBehaviorAnalysis() {
  // Tab 2 (Mappa Visiva & Relazioni) è indipendente dal filtro/slider della Tab 1: usa sempre la fascia standard k_sigma=1.0
  const url = `/api/behavior-visual-analysis?cfg_idx=${state.cfgIdx}&min_jaccard=${state.minJaccard}&k_sigma=1.0`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.status !== "ok") return;

  state.visualData = data;
  state.visualDataKSigma = 1.0;

  const behs = data.behaviors || [];
  if (state.focalBehaviorIdx === null || !behs.some((b) => b.behavior_idx === state.focalBehaviorIdx)) {
    state.focalBehaviorIdx = data.default_focal_idx !== undefined ? data.default_focal_idx : 0;
  }

  renderFocalBehaviorDropdown(behs);

  state.netNavMode = true;
  if (document.getElementById("beh-net-cy")) {
    await loadNavigationStep([state.focalBehaviorIdx]);
  }
  renderQuadrantBubbleChart(data);
}

function renderFocalBehaviorDropdown(behs) {
  const lbl = document.getElementById("focal-beh-dd-label");
  const menu = document.getElementById("focal-beh-dd-menu");
  if (!menu) return;
  const activeBeh = behs.find((b) => b.behavior_idx === state.focalBehaviorIdx) || behs[0];
  if (lbl && activeBeh) {
    lbl.textContent = `${activeBeh.id} · ${formatTC(activeBeh.TC)}`;
  }
  const sortedBehs = [...behs].sort((a, b) => b.S - a.S);
  menu.innerHTML = sortedBehs
    .map((b) => {
      const mini = buildMiniUmlPreviewSvg(b, 5, 3);
      return `<button type="button" class="focal-dd-item ${b.behavior_idx === state.focalBehaviorIdx ? "active" : ""}" data-bidx="${b.behavior_idx}">
        <span class="beh-id-badge">${b.id}</span>
        <div class="focal-dd-mini">${mini}</div>
        <span class="focal-dd-tc">${formatTC(b.TC)}</span>
      </button>`;
    })
    .join("");
  menu.querySelectorAll(".focal-dd-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      menu.classList.add("hidden");
      document.getElementById("focal-beh-dd-trigger")?.setAttribute("aria-expanded", "false");
      setFocalBehavior(Number(btn.dataset.bidx));
    });
  });
}

function updateQuadrantSelectionOnly() {
  const chart = state.quadrantChart;
  if (!chart || !chart.data || !chart.data.datasets || !chart.data.datasets[0]) return false;
  const ds = chart.data.datasets[0];
  const pts = ds.data || [];
  const cmpSet = new Set(state.netCompareMode ? state.netCompareSelected : []);
  ds.backgroundColor = pts.map((b) =>
    cmpSet.has(b.behavior_idx)
      ? "rgba(124, 58, 237, 0.92)"
      : b.behavior_idx === state.focalBehaviorIdx
      ? "rgba(37, 99, 235, 0.90)"
      : "rgba(148, 163, 184, 0.58)"
  );
  ds.borderColor = pts.map((b) =>
    cmpSet.has(b.behavior_idx)
      ? "#5b21b6"
      : b.behavior_idx === state.focalBehaviorIdx
      ? "#1e3a8a"
      : "#475569"
  );
  ds.borderWidth = pts.map((b) =>
    cmpSet.has(b.behavior_idx) ? 3.4 : b.behavior_idx === state.focalBehaviorIdx ? 3.2 : 1.6
  );
  chart.update("none");
  return true;
}

function setFocalBehavior(bIdx) {
  state.focalBehaviorIdx = bIdx;
  if (state.visualData) {
    renderFocalBehaviorDropdown(state.visualData.behaviors || []);
    state.netNavMode = true;
    loadNavigationStep([bIdx]);
    if (!updateQuadrantSelectionOnly()) {
      renderQuadrantBubbleChart(state.visualData);
    }
  }
}

function updateNetCompareUi() {
  const btnMode = document.getElementById("btn-net-compare-mode");
  const cntEl = document.getElementById("net-compare-count");
  const banner = document.getElementById("net-compare-banner");
  const namesEl = document.getElementById("net-compare-names");
  const btnLaunch = document.getElementById("btn-net-launch-compare");

  const cnt = state.netCompareSelected.length;
  if (cntEl) cntEl.textContent = cnt;
  if (btnMode) btnMode.classList.toggle("btn-accent", state.netCompareMode);
  if (banner) banner.classList.toggle("hidden", !state.netCompareMode);

  if (namesEl) {
    if (cnt === 0) {
      namesEl.textContent = "nessuno selezionato";
    } else {
      namesEl.textContent = state.netCompareSelected.map((idx) => `B${idx + 1}`).join(" vs ");
    }
  }
  if (btnLaunch) btnLaunch.disabled = cnt !== 2;
}

function escapeXmlForSvg(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildFocalNodeSvg(beh, opts = {}) {
  const { isCenter = false, isNav = false, navNb = null, isWorse = false } = opts;
  const mini = buildMiniUmlInnerSvg(beh, isCenter ? "fc" : "fn", 4);
  const minW = isNav && !isCenter ? 210 : 156;
  const w = Math.max(minW, mini.width + 20);
  const topHeaderH = 22;
  const miniOffsetY = topHeaderH + 2;
  const kpiH = isNav && !isCenter && navNb ? 26 : 0;
  const h = miniOffsetY + mini.height + kpiH + 6;

  const titleText = isCenter ? `🎯 ${beh.id}` : `${beh.id}`;
  const titleBg = isCenter ? "#dbeafe" : "#f1f5f9";
  const titleColor = isCenter ? "#1e40af" : "#0f172a";

  const miniOffsetX = Math.round((w - mini.width) / 2);

  let kpiSvg = "";
  if (isNav && !isCenter && navNb) {
    const isZero = Boolean(navNb.no_co_occurrence);
    const stroke = isZero ? "#cbd5e1" : isWorse ? "#fca5a5" : "#93c5fd";
    const fill = isZero ? "#f8fafc" : isWorse ? "#fef2f2" : "#eff6ff";
    const txtColor = isZero ? "#64748b" : isWorse ? "#b91c1c" : "#1d4ed8";

    let text = "";
    if (isZero) {
      text = "0 PE · mai insieme";
    } else {
      const tcStr = formatTC(navNb.combined_tc);
      let deltaStr = "";
      if (navNb.tc_delta !== null && navNb.tc_delta !== undefined) {
        const sign = navNb.tc_delta > 0 ? "+" : "";
        deltaStr = ` (${sign}${formatTC(navNb.tc_delta)})`;
      }
      text = `${navNb.co_pe} PE · TC ${tcStr}${deltaStr}`;
    }

    const ky = miniOffsetY + mini.height + 2;
    kpiSvg = `
      <rect x="8" y="${ky}" width="${w - 16}" height="21" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>
      <text x="${w / 2}" y="${ky + 14}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="9.8" font-weight="700" fill="${txtColor}" text-anchor="middle">${escapeXml(text)}</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>${mini.defs}</defs>
    <rect x="6" y="4" width="54" height="16" rx="4" fill="${titleBg}"/>
    <text x="33" y="15.5" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="10.5" font-weight="800" fill="${titleColor}" text-anchor="middle">${escapeXml(titleText)}</text>
    <g transform="translate(${miniOffsetX}, ${miniOffsetY})">${mini.inner}</g>
    ${kpiSvg}
  </svg>`;

  return {
    uri: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
    width: w,
    height: h,
  };
}

function updateNetNavUi() {
  const btnNav = document.getElementById("btn-net-nav-mode");
  const navBar = document.getElementById("net-nav-bar");
  const selFocal = document.getElementById("select-focal-beh");
  const btnCompare = document.getElementById("btn-net-compare-mode");

  if (btnNav) {
    btnNav.classList.toggle("btn-nav-active", state.netNavMode);
    btnNav.innerHTML = state.netNavMode
      ? STRINGS.page3_nav_btn_active_label
      : STRINGS.page3_nav_btn_label;
  }
  if (navBar) {
    navBar.classList.toggle("hidden", !state.netNavMode);
  }
  if (selFocal) {
    selFocal.disabled = false;
  }
  if (btnCompare) {
    btnCompare.disabled = false;
  }

  if (!state.netNavMode || !state.netNavData) return;

  const pathWrap = document.getElementById("net-nav-path");
  const peEl = document.getElementById("net-nav-pe-val");
  const tcEl = document.getElementById("net-nav-tc-val");
  const deltaLogEl = document.getElementById("net-nav-delta-log-val");

  const d = state.netNavData;
  if (peEl) {
    peEl.textContent = `${d.current_pe_count} (${d.current_pe_pct}%)`;
  }
  if (tcEl) {
    tcEl.textContent = formatTC(d.current_mean_tc);
  }
  if (deltaLogEl) {
    if (
      d.current_mean_tc !== null &&
      d.current_mean_tc !== undefined &&
      d.global_pe_tc_mean !== null &&
      d.global_pe_tc_mean !== undefined
    ) {
      // Same sign convention as TC̄ - TC in lists: positive = faster than log mean (green/blue), negative = slower (red)
      const diff = Number(d.global_pe_tc_mean) - Number(d.current_mean_tc);
      const sign = diff > 0 ? "+" : "";
      deltaLogEl.textContent = `${sign}${formatTC(diff)}`;
      deltaLogEl.className = diff > 0 ? "pos-imp" : diff < 0 ? "neg-imp" : "nav-delta-neutral";
    } else {
      deltaLogEl.textContent = "-";
      deltaLogEl.className = "";
    }
  }

  if (pathWrap) {
    const steps = (d.steps || []).filter((s) => !s.is_root);
    pathWrap.innerHTML = steps
      .map((s, idx) => {
        const isLast = idx === steps.length - 1;
        const sep = idx > 0 ? `<span class="net-nav-sep">→</span>` : "";
        return `${sep}<button type="button" class="net-nav-crumb ${isLast ? "active" : ""}" data-step-idx="${idx}" title="${escapeXmlForSvg(s.short_flow)}">${s.behavior_id}</button>`;
      })
      .join("");

    pathWrap.querySelectorAll(".net-nav-crumb:not(.active)").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stepIdx = Number(btn.dataset.stepIdx);
        if (!Number.isNaN(stepIdx) && stepIdx >= 0) {
          const nextPath = state.netNavPath.slice(0, stepIdx + 1);
          loadNavigationStep(nextPath);
        }
      });
    });
  }
}

async function loadNavigationStep(pathArr) {
  const cleanPath = (pathArr || []).filter((x) => Number.isInteger(x) && x >= 0);
  if (cleanPath.length === 0) return;

  const url = `/api/behavior-navigation-step?cfg_idx=${state.cfgIdx}&path=${cleanPath.join(",")}&k_sigma=1.0&exclude_redundant=${
    state.navExcludeRedundant ? 1 : 0
  }`;
  const res = await fetch(url);
  const navData = await res.json();
  if (navData.status !== "ok") return;

  state.netNavPath = navData.path || cleanPath;
  state.netNavData = navData;
  const lastIdx = state.netNavPath[state.netNavPath.length - 1];
  state.focalBehaviorIdx = lastIdx;
  const selFocal = document.getElementById("select-focal-beh");
  if (selFocal) selFocal.value = String(lastIdx);

  updateNetNavUi();
  if (state.visualData) {
    renderBehaviorNetworkGraph(state.visualData);
    updateQuadrantSelectionOnly();
  }
}

function openNavStepsModal() {
  const modal = document.getElementById("nav-steps-modal");
  const tbody = document.getElementById("nav-steps-tbody");
  if (!modal || !tbody || !state.netNavData) return;

  const steps = state.netNavData.steps || [];
  const cumLabels = [];

  tbody.innerHTML = steps
    .map((s, idx) => {
      const isCurrent = idx === steps.length - 1;
      let filterHtml = "";
      let rowAttr = "";
      let stepCellHtml = `<strong>#${s.step}</strong>`;
      if (s.is_root) {
        filterHtml = `<strong>${STRINGS.modal_nav_steps_root_label}</strong>`;
      } else {
        cumLabels.push(s.behavior_id);
        stepCellHtml = `<div class="nav-step-cell-wrap"><strong>#${s.step}</strong><span class="nav-step-action-pill">+${s.behavior_id}</span></div>`;
        const beh = findBehaviorByIdx(s.behavior_idx);
        const miniSvg = beh && beh.dag ? `<div class="nav-step-mini-uml">${buildMiniUmlPreviewSvg(beh, 5, 3)}</div>` : "";
        filterHtml = `
          <div class="nav-step-filter-cell">
            <div class="nav-step-filter-text">
              <strong>${cumLabels.join(" ∧ ")}</strong>
            </div>
            ${miniSvg}
          </div>`;
        rowAttr = ` data-bidx="${s.behavior_idx}"`;
      }

      let deltaHtml = `<span class="nav-delta-neutral">—</span>`;
      if (!s.is_root && s.tc_delta !== null && s.tc_delta !== undefined) {
        const pctSign = s.tc_delta_pct > 0 ? "+" : "";
        const cls = s.tc_delta > 0 ? "nav-delta-worse" : s.tc_delta < 0 ? "nav-delta-better" : "nav-delta-neutral";
        const arrow = s.tc_delta > 0 ? "▲" : s.tc_delta < 0 ? "▼" : "•";
        const pctStr = s.tc_delta_pct !== null && s.tc_delta_pct !== undefined ? ` (${pctSign}${s.tc_delta_pct}%)` : "";
        deltaHtml = `<span class="${cls}">${arrow} ${formatTCDeltaInRefUnit(s.tc_delta, s.mean_tc)}${pctStr}</span>`;
      }

      return `
        <tr class="${isCurrent ? "nav-step-current" : ""}"${rowAttr}>
          <td>${stepCellHtml}</td>
          <td>${filterHtml}</td>
          <td><strong>${s.pe_count}</strong> <span style="color:#64748b;font-size:11px;">(${s.pe_pct}%)</span></td>
          <td><strong>${formatTC(s.mean_tc)}</strong></td>
          <td>${deltaHtml}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll("tr[data-bidx]").forEach((tr) => {
    tr.addEventListener("mouseenter", () => {
      const beh = findBehaviorByIdx(tr.dataset.bidx);
      const anchor = tr.querySelector(".beh-mini-uml-wrap") || tr;
      if (beh) showBehUmlHoverCard(beh, anchor);
    });
    tr.addEventListener("mouseleave", () => {
      hideBehUmlHoverCard();
    });
  });

  modal.classList.remove("hidden");
}

function closeNavStepsModal() {
  hideBehUmlHoverCard();
  document.getElementById("nav-steps-modal")?.classList.add("hidden");
}

function renderBehaviorNetworkGraph(data) {
  const container = document.getElementById("beh-network-cy");
  if (!container) return;
  if (state.netCy) state.netCy.destroy();

  const behs = data.behaviors || [];
  const centerBeh = behs.find((b) => b.behavior_idx === state.focalBehaviorIdx) || behs[0];
  if (!centerBeh) return;

  const isNav = Boolean(state.netNavMode && state.netNavData);
  let rawNeighbors = [];
  let baselineTc = centerBeh.TC;

  if (isNav) {
    rawNeighbors = state.netNavData.top_neighbors || [];
    if (state.netNavData.current_mean_tc !== null && state.netNavData.current_mean_tc !== undefined) {
      baselineTc = state.netNavData.current_mean_tc;
    }
  } else {
    rawNeighbors = (data.focal_neighbors && data.focal_neighbors[String(centerBeh.behavior_idx)]) || [];
  }

  const topNeighbors = rawNeighbors.slice(0, state.focalTopN || 5);

  const leafMsgEl = document.getElementById("net-nav-leaf-msg");
  if (leafMsgEl) {
    leafMsgEl.classList.toggle("hidden", !(isNav && topNeighbors.length === 0));
  }

  const elements = [];
  const behByIdx = new Map(behs.map((b) => [b.behavior_idx, b]));

  // Vertical top-down BFS-style layout:
  // Compact ancestor trail (top -> down, dashed) -> Active center node -> Candidate children fanned horizontally below
  const ancestorIdxs = isNav && state.netNavPath.length > 1 ? state.netNavPath.slice(0, -1) : [];
  const navSteps = (isNav && state.netNavData && state.netNavData.steps) || [];
  const ancestorStepY = 66;
  const centerX = 0;
  const centerY = ancestorIdxs.length > 0 ? (ancestorIdxs.length - 1) * ancestorStepY + 94 : 0;

  ancestorIdxs.forEach((aIdx, k) => {
    const aBeh = behByIdx.get(aIdx);
    if (!aBeh) return;
    const nodeId = `anc_${k}_${aBeh.id}`;
    elements.push({
      data: {
        id: nodeId,
        display_id: aBeh.id,
        behavior_idx: aBeh.behavior_idx,
        is_center: false,
        is_ancestor: true,
        step_idx: k,
        zone: aBeh.zone,
        short_flow: aBeh.short_flow,
        S: aBeh.S,
        TC: aBeh.TC,
        node_w: 112,
        node_h: 30,
        label: `#${k + 1} · ${aBeh.id}`,
      },
      position: { x: centerX, y: k * ancestorStepY },
    });

    const nextTargetId =
      k < ancestorIdxs.length - 1
        ? `anc_${k + 1}_${(behByIdx.get(ancestorIdxs[k + 1]) || {}).id || ancestorIdxs[k + 1]}`
        : centerBeh.id;
    const nextStepInfo = navSteps[k + 2];
    const trailLbl = nextStepInfo ? `${nextStepInfo.pe_count} PE` : "";
    elements.push({
      data: {
        id: `trail_${k}`,
        source: nodeId,
        target: nextTargetId,
        weight: 2.0,
        is_trail: true,
        is_zero: false,
        is_worse: false,
        label: trailLbl,
      },
    });
  });

  const centerNodeSvg = buildFocalNodeSvg(centerBeh, { isCenter: true, isNav: false });

  elements.push({
    data: {
      id: centerBeh.id,
      display_id: centerBeh.id,
      behavior_idx: centerBeh.behavior_idx,
      is_center: true,
      is_ancestor: false,
      is_compare_picked: false,
      zone: centerBeh.zone,
      short_flow: centerBeh.short_flow,
      S: centerBeh.S,
      TC: centerBeh.TC,
      node_svg: centerNodeSvg.uri,
      node_w: centerNodeSvg.width,
      node_h: centerNodeSvg.height,
      label: "",
    },
    position: { x: centerX, y: centerY },
  });

  const childItems = topNeighbors.map((nb, idx) => {
    const isZero = Boolean(nb.no_co_occurrence);
    const isWorse = !isZero && nb.combined_tc !== null && nb.combined_tc > baselineTc;
    const nbBeh = behByIdx.get(nb.neighbor_idx) || {
      behavior_idx: nb.neighbor_idx,
      id: nb.neighbor_id,
      dag: null,
    };
    const nbNodeSvg = buildFocalNodeSvg(nbBeh, {
      isCenter: false,
      isNav,
      navNb: isNav ? nb : null,
      isWorse,
    });
    return { nb, idx, isZero, isWorse, nbNodeSvg };
  });

  const gapX = 28;
  const totalRowW =
    childItems.reduce((acc, it) => acc + it.nbNodeSvg.width, 0) +
    Math.max(0, childItems.length - 1) * gapX;
  const childY = centerY + Math.round(centerNodeSvg.height / 2) + 175;
  let curX = centerX - totalRowW / 2;

  childItems.forEach(({ nb, idx, isZero, isWorse, nbNodeSvg }) => {
    const nx = curX + nbNodeSvg.width / 2;
    curX += nbNodeSvg.width + gapX;

    elements.push({
      data: {
        id: nb.neighbor_id,
        display_id: nb.neighbor_id,
        behavior_idx: nb.neighbor_idx,
        is_center: false,
        is_ancestor: false,
        is_nav_mode: isNav,
        is_compare_picked: false,
        zone: nb.zone,
        short_flow: nb.short_flow,
        S: nb.S,
        TC: nb.TC,
        co_pe: nb.co_pe,
        confidence_pct: nb.confidence_pct,
        combined_tc: nb.combined_tc,
        tc_delta: nb.tc_delta !== undefined ? nb.tc_delta : null,
        no_co_occurrence: isZero,
        node_svg: nbNodeSvg.uri,
        node_w: nbNodeSvg.width,
        node_h: nbNodeSvg.height,
        label: "",
      },
      position: { x: nx, y: childY },
    });

    const edgeW = isZero ? 2.2 : Math.min(7, Math.max(2.2, 1.8 + (nb.confidence_pct / 100) * 4.5));
    elements.push({
      data: {
        id: `fe_${idx}`,
        source: centerBeh.id,
        target: nb.neighbor_id,
        weight: edgeW,
        is_trail: false,
        is_zero: isZero,
        is_worse: isWorse,
        label: isZero ? "0% insieme (mai)" : `${nb.confidence_pct}% insieme`,
      },
    });
  });

  const cy = cytoscape({
    container,
    elements,
    userZoomingEnabled: false,
    userPanningEnabled: true,
    minZoom: 0.25,
    maxZoom: 2.0,
    style: [
      {
        selector: "node[?is_center]",
        style: {
          shape: "round-rectangle",
          width: "data(node_w)",
          height: "data(node_h)",
          label: "",
          "background-image": "data(node_svg)",
          "background-fit": "none",
          "background-position-x": "50%",
          "background-position-y": "50%",
          "background-color": "#eff6ff",
          "border-width": 3,
          "border-color": "#2563eb",
        },
      },
      {
        selector: "node[?is_ancestor]",
        style: {
          shape: "round-rectangle",
          width: "data(node_w)",
          height: "data(node_h)",
          label: "data(label)",
          "text-valign": "center",
          "text-halign": "center",
          "font-size": "11.5px",
          "font-weight": "bold",
          color: "#475569",
          "background-color": "#f1f5f9",
          "border-width": 1.6,
          "border-style": "dashed",
          "border-color": "#94a3b8",
          opacity: 0.88,
        },
      },
      {
        selector: "node[!is_center][!is_ancestor]",
        style: {
          shape: "round-rectangle",
          width: "data(node_w)",
          height: "data(node_h)",
          label: "",
          "background-image": "data(node_svg)",
          "background-fit": "none",
          "background-position-x": "50%",
          "background-position-y": "50%",
          "background-color": "#ffffff",
          "border-width": 2,
          "border-color": "#64748b",
        },
      },
      {
        selector: "edge[?is_trail]",
        style: {
          "curve-style": "straight",
          "target-arrow-shape": "triangle",
          "arrow-scale": 1.0,
          width: 2.4,
          "line-style": "dashed",
          "line-dash-pattern": [6, 4],
          "line-color": "#94a3b8",
          "target-arrow-color": "#94a3b8",
          label: "data(label)",
          "font-size": "10px",
          "font-weight": "bold",
          color: "#475569",
          "text-background-color": "#f8fafc",
          "text-background-opacity": 0.94,
          "text-background-padding": "3px",
          "text-border-color": "#cbd5e1",
          "text-border-width": 1,
        },
      },
      {
        selector: "edge[!is_trail]",
        style: {
          "curve-style": "straight",
          "target-arrow-shape": "triangle",
          "arrow-scale": 1.1,
          width: "data(weight)",
          "line-style": (ele) => (ele.data("is_zero") ? "dashed" : "solid"),
          "line-color": (ele) => (ele.data("is_zero") ? "#64748b" : ele.data("is_worse") ? "#dc2626" : "#2563eb"),
          "target-arrow-color": (ele) =>
            ele.data("is_zero") ? "#64748b" : ele.data("is_worse") ? "#dc2626" : "#2563eb",
          label: "data(label)",
          "font-size": "10.5px",
          "font-weight": "bold",
          "text-wrap": "wrap",
          color: "#0f172a",
          "text-background-color": "#ffffff",
          "text-background-opacity": 0.94,
          "text-background-padding": "4px",
          "text-border-color": "#cbd5e1",
          "text-border-width": 1,
          "text-border-opacity": 0.9,
        },
      },
    ],
    layout: { name: "preset", padding: 28 },
  });

  const focusEles = cy.nodes().filter((el) => {
    if (el.data("is_center") || !el.data("is_ancestor")) return true;
    return Number(el.data("step_idx")) >= ancestorIdxs.length - 2;
  });
  cy.fit(focusEles.length ? focusEles : undefined, 26);
  const toolbarHost = container.classList.contains("compare-cy-box")
    ? container
    : container.parentElement || container;
  attachZoomToolbar(toolbarHost, cy);

  const tooltip = document.getElementById("net-hover-tooltip");
  const hoverHeaderEl = document.getElementById("net-hover-header");
  const hoverUmlWrap = document.getElementById("net-hover-uml-wrap");
  const hoverUmlCyEl = document.getElementById("net-hover-uml-cy");
  const hoverHintEl = document.getElementById("net-hover-hint");

  const destroyNetHoverUml = () => {
    if (state.netHoverUmlCy) {
      state.netHoverUmlCy.destroy();
      state.netHoverUmlCy = null;
    }
  };

  cy.on("mouseover", "node", (evt) => {
    const d = evt.target.data();
    if (!tooltip || !hoverHeaderEl || !hoverHintEl) return;

    const labelId = d.display_id || d.id;
    if (d.is_ancestor) {
      hoverHeaderEl.innerHTML = `
        <div style="font-weight:800;font-size:13px;">↩️ Passo #${Number(d.step_idx) + 1}: ${labelId}</div>
        <div style="color:#cbd5e1;">${d.short_flow}</div>
      `;
      hoverHintEl.innerHTML = `👉 <strong>Clicca</strong> per tornare indietro a questo passo del percorso`;
    } else if (d.is_center) {
      hoverHeaderEl.innerHTML = `
        <div style="font-weight:800;font-size:13px;">🎯 Behavior Attivo: ${labelId}</div>
        <div style="color:#cbd5e1;">${d.short_flow}</div>
      `;
      hoverHintEl.innerHTML = STRINGS.page3_nav_tooltip_center_hint;
    } else if (d.is_nav_mode) {
      const desc = d.no_co_occurrence
        ? STRINGS.page3_nav_tooltip_zero_desc
        : `Nel percorso attuale: <strong>${d.confidence_pct}%</strong> (${d.co_pe} PE) · Nuovo TC: <strong>${formatTC(d.combined_tc)}</strong>`;
      hoverHeaderEl.innerHTML = `
        <div style="font-weight:800;font-size:13px;">🧭 Candidato: ${labelId}</div>
        <div style="color:#cbd5e1;">${desc}</div>
      `;
      hoverHintEl.innerHTML = STRINGS.page3_nav_tooltip_candidate_hint;
    } else {
      const desc = d.no_co_occurrence
        ? `Non si verifica mai insieme a ${centerBeh.id} (<strong>0%</strong> · 0 PE)`
        : `Insieme a ${centerBeh.id} nel <strong>${d.confidence_pct}%</strong> dei casi (${d.co_pe} PE)`;
      hoverHeaderEl.innerHTML = `
        <div style="font-weight:800;font-size:13px;">🔗 Behavior Collegato: ${labelId}</div>
        <div style="color:#cbd5e1;">${desc}</div>
      `;
      hoverHintEl.innerHTML = `👉 <strong>Clicca</strong> per portarlo al centro del Grafo Focale`;
    }

    // Position tooltip in the opposite top corner relative to the hovered node so it never covers candidates
    const rPos = evt.target.renderedPosition();
    const boxW = container.clientWidth || 900;
    if (rPos && rPos.x < boxW * 0.5) {
      tooltip.style.left = "auto";
      tooltip.style.right = "14px";
      tooltip.style.top = "56px";
      tooltip.style.bottom = "auto";
    } else {
      tooltip.style.left = "14px";
      tooltip.style.right = "auto";
      tooltip.style.top = "14px";
      tooltip.style.bottom = "auto";
    }
    tooltip.classList.remove("hidden");

    const behObj = behByIdx.get(Number(d.behavior_idx));
    if (hoverUmlWrap && hoverUmlCyEl && behObj && behObj.dag) {
      hoverUmlWrap.classList.remove("hidden");
      destroyNetHoverUml();
      const umlElems = [...(behObj.dag.nodes || []), ...(behObj.dag.edges || [])];
      state.netHoverUmlCy = cytoscape({
        container: hoverUmlCyEl,
        elements: umlElems,
        userZoomingEnabled: false,
        userPanningEnabled: false,
        boxSelectionEnabled: false,
        autoungrabify: true,
        style: buildExplicitDagStylesheet([], [], true),
        layout: {
          name: "dagre",
          rankDir: "LR",
          nodeSep: 20,
          rankSep: 76,
          padding: 10,
        },
      });
      state.netHoverUmlCy.fit(undefined, 10);
    } else if (hoverUmlWrap) {
      hoverUmlWrap.classList.add("hidden");
    }
  });

  cy.on("mouseout", "node", () => {
    tooltip?.classList.add("hidden");
    destroyNetHoverUml();
  });

  cy.on("tap", "node", (evt) => {
    const d = evt.target.data();
    const bIdx = Number(d.behavior_idx);

    if (d.is_ancestor) {
      const stepIdx = Number(d.step_idx);
      if (!Number.isNaN(stepIdx) && stepIdx >= 0) {
        loadNavigationStep(state.netNavPath.slice(0, stepIdx + 1));
      }
      return;
    }

    if (d.is_center) {
      openBehaviorPopup(bIdx, true);
    } else if (state.netNavMode) {
      if (d.no_co_occurrence) return;
      loadNavigationStep([...state.netNavPath, bIdx]);
    } else {
      setFocalBehavior(bIdx);
    }
  });

  state.netCy = cy;
}

function renderQuadrantBubbleChart(data) {
  const canvas = document.getElementById("beh-quadrant-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (state.quadrantChart) state.quadrantChart.destroy();

  // Slegato da qualsiasi filtro a zone: considera sempre TUTTI i behaviors della configurazione attiva
  const allBubbles = data.bubbles || [];
  const qCounts = {
    all: allBubbles.length,
    critical_bottleneck: 0,
    fast_pillar: 0,
    rare_anomaly: 0,
    fast_niche: 0,
  };
  allBubbles.forEach((b) => {
    if (qCounts[b.quadrant] !== undefined) qCounts[b.quadrant] += 1;
  });
  Object.entries(qCounts).forEach(([qk, cnt]) => {
    const el = document.getElementById(`qcnt-${qk}`);
    if (el) el.textContent = String(cnt);
  });

  const activeQ = state.quadrantFilter || "all";
  const bubbles = allBubbles
    .filter((b) => activeQ === "all" || b.quadrant === activeQ)
    .map((b) => ({ ...b, r: 9 }));

  const meanTC = data.mean_tc || 0;
  const meanS = data.mean_support || 0;

  const selCount = bubbles.length;
  const selAvgTc = selCount ? bubbles.reduce((acc, b) => acc + Number(b.x || 0), 0) / selCount : null;
  const selAvgS = selCount ? bubbles.reduce((acc, b) => acc + Number(b.y || 0), 0) / selCount : null;
  const elMeanTc = document.getElementById("strat-kpi-mean-tc");
  const elMeanS = document.getElementById("strat-kpi-mean-s");
  const elCnt = document.getElementById("strat-kpi-count");
  const elSelTc = document.getElementById("strat-kpi-sel-tc");
  const elSelS = document.getElementById("strat-kpi-sel-s");
  const elSelTcPill = document.getElementById("strat-kpi-sel-tc-pill");
  const elSelSPill = document.getElementById("strat-kpi-sel-s-pill");
  const isAllQuad = activeQ === "all";
  if (elMeanTc) elMeanTc.textContent = formatTC(meanTC);
  if (elMeanS) elMeanS.textContent = `${Number(meanS).toFixed(1)} PE`;
  if (elCnt) elCnt.textContent = `${selCount} / ${allBubbles.length}`;
  if (elSelTcPill) elSelTcPill.classList.toggle("hidden", isAllQuad);
  if (elSelSPill) elSelSPill.classList.toggle("hidden", isAllQuad);
  if (elSelTc) elSelTc.textContent = selAvgTc !== null ? formatTC(selAvgTc) : "-";
  if (elSelS) elSelS.textContent = selAvgS !== null ? `${selAvgS.toFixed(1)} PE` : "-";

  const refBubbles = bubbles.length ? bubbles : allBubbles;
  const allX = refBubbles.map((b) => b.x);
  const allY = refBubbles.map((b) => b.y);
  const minX = allX.length ? Math.min(...allX) : 0;
  const maxX = allX.length ? Math.max(...allX) : 100;
  const spanX = Math.max(1, maxX - minX);
  const axisMinX = Math.max(0, minX - spanX * 0.1);
  const axisMaxX = maxX + spanX * 0.1;

  const minY = allY.length ? Math.min(...allY) : 0;
  const maxY = allY.length ? Math.max(...allY) : 100;
  const spanY = Math.max(1, maxY - minY);
  const axisMinY = Math.max(0, Math.floor(minY - spanY * 0.1));
  const axisMaxY = Math.ceil(maxY + spanY * 0.12);

  const quadrantBgPlugin = {
    id: "quadrantBackgrounds",
    beforeDraw(chart) {
      const { ctx: c, chartArea, scales } = chart;
      if (!chartArea || !scales.x || !scales.y) return;

      const xMid = Math.max(chartArea.left, Math.min(chartArea.right, scales.x.getPixelForValue(meanTC)));
      const yMid = Math.max(chartArea.top, Math.min(chartArea.bottom, scales.y.getPixelForValue(meanS)));

      c.save();

      c.fillStyle = "rgba(34, 197, 94, 0.08)";
      c.fillRect(chartArea.left, chartArea.top, xMid - chartArea.left, yMid - chartArea.top);

      c.fillStyle = "rgba(239, 68, 68, 0.10)";
      c.fillRect(xMid, chartArea.top, chartArea.right - xMid, yMid - chartArea.top);

      c.fillStyle = "rgba(59, 130, 246, 0.05)";
      c.fillRect(chartArea.left, yMid, xMid - chartArea.left, chartArea.bottom - yMid);

      c.fillStyle = "rgba(234, 179, 8, 0.09)";
      c.fillRect(xMid, yMid, chartArea.right - xMid, chartArea.bottom - yMid);

      c.setLineDash([6, 4]);
      c.lineWidth = 1.6;
      c.strokeStyle = "#475569";

      c.beginPath();
      if (meanTC >= scales.x.min && meanTC <= scales.x.max) {
        c.moveTo(xMid, chartArea.top);
        c.lineTo(xMid, chartArea.bottom);
      }
      if (meanS >= scales.y.min && meanS <= scales.y.max) {
        c.moveTo(chartArea.left, yMid);
        c.lineTo(chartArea.right, yMid);
      }
      c.stroke();

      c.font = "bold 11.5px Inter, sans-serif";
      const stripParens = (txt) => String(txt || "").replace(/\s*\([^)]*\)\s*/g, "").trim();
      if (activeQ === "all" || activeQ === "fast_pillar") {
        c.fillStyle = "#15803d";
        c.textAlign = "left";
        c.fillText(stripParens(S("page3_canvas_q_fast_pillars", "🚀 PILASTRI VELOCI")), chartArea.left + 10, chartArea.top + 18);
      }
      if (activeQ === "all" || activeQ === "critical_bottleneck") {
        c.fillStyle = "#b91c1c";
        c.textAlign = "right";
        c.fillText(stripParens(S("page3_canvas_q_critical_bottlenecks", "🚨 COLLI DI BOTTIGLIA CRITICI")), chartArea.right - 10, chartArea.top + 18);
      }
      if (activeQ === "all" || activeQ === "fast_niche") {
        c.fillStyle = "#0369a1";
        c.textAlign = "left";
        c.fillText(stripParens(S("page3_canvas_q_fast_niche", "💡 RAPIDI RARI")), chartArea.left + 10, chartArea.bottom - 10);
      }
      if (activeQ === "all" || activeQ === "rare_anomaly") {
        c.fillStyle = "#a16207";
        c.textAlign = "right";
        c.fillText(stripParens(S("page3_canvas_q_slow_anomalies", "⚠️ ANOMALIE LENTE")), chartArea.right - 10, chartArea.bottom - 10);
      }

      // Draw bold mean TC and mean Support pill labels directly on the X and Y axes
      c.font = "bold 10.5px Inter, sans-serif";
      if (meanTC >= scales.x.min && meanTC <= scales.x.max) {
        const lblX = `μ ${formatTC(meanTC)}`;
        const tw = c.measureText(lblX).width + 10;
        const bx = Math.max(chartArea.left, Math.min(chartArea.right - tw, xMid - tw / 2));
        const by = chartArea.bottom + 2;
        c.fillStyle = "#0f172a";
        c.fillRect(bx, by, tw, 17);
        c.fillStyle = "#ffffff";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(lblX, bx + tw / 2, by + 8.5);
      }
      if (meanS >= scales.y.min && meanS <= scales.y.max) {
        const lblY = `μ ${Math.round(meanS)}`;
        const tw = c.measureText(lblY).width + 10;
        const bx = Math.max(2, chartArea.left - tw - 4);
        const by = Math.max(chartArea.top, Math.min(chartArea.bottom - 17, yMid - 8.5));
        c.fillStyle = "#0f172a";
        c.fillRect(bx, by, tw, 17);
        c.fillStyle = "#ffffff";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(lblY, bx + tw / 2, by + 8.5);
      }

      c.restore();
    },
    afterDatasetsDraw(chart) {
      const { ctx: c } = chart;
      const meta = chart.getDatasetMeta(0);
      c.save();
      c.font = "bold 9.5px Inter, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";

      const placedBoxes = [];
      const candidates = meta.data
        .map((pt, idx) => ({ pt, b: bubbles[idx] }))
        .filter((item) => item.b && item.pt)
        .sort((a, b) => {
          const aSel = a.b.behavior_idx === state.focalBehaviorIdx ? 1 : 0;
          const bSel = b.b.behavior_idx === state.focalBehaviorIdx ? 1 : 0;
          if (aSel !== bSel) return bSel - aSel;
          return b.b.y - a.b.y;
        });

      candidates.forEach(({ pt, b }) => {
        const boxW = 24;
        const boxH = 13;
        const x1 = pt.x - boxW / 2;
        const y1 = pt.y - boxH / 2;
        const x2 = pt.x + boxW / 2;
        const y2 = pt.y + boxH / 2;

        const collides = placedBoxes.some(
          (box) => !(x2 < box.x1 || x1 > box.x2 || y2 < box.y1 || y1 > box.y2)
        );
        if (!collides) {
          const isHighlighted =
            b.behavior_idx === state.focalBehaviorIdx ||
            (state.netCompareMode && state.netCompareSelected.includes(b.behavior_idx));
          c.fillStyle = isHighlighted ? "#ffffff" : "#0f172a";
          c.fillText(b.id, pt.x, pt.y);
          placedBoxes.push({ x1: x1 - 3, y1: y1 - 3, x2: x2 + 3, y2: y2 + 3 });
        }
      });
      c.restore();
    },
  };

  // Colori uniformi neutri per tutte le bolle (i quadranti mostrano già tempi e frequenze);
  // il Behavior focale è evidenziato in blu vivo, i 2 selezionati per il confronto in viola.
  const cmpSet = new Set(state.netCompareMode ? state.netCompareSelected : []);
  const bgColors = bubbles.map((b) =>
    cmpSet.has(b.behavior_idx)
      ? "rgba(124, 58, 237, 0.92)"
      : b.behavior_idx === state.focalBehaviorIdx
      ? "rgba(37, 99, 235, 0.90)"
      : "rgba(148, 163, 184, 0.58)"
  );
  const borderColors = bubbles.map((b) =>
    cmpSet.has(b.behavior_idx)
      ? "#5b21b6"
      : b.behavior_idx === state.focalBehaviorIdx
      ? "#1e3a8a"
      : "#475569"
  );
  const borderWidths = bubbles.map((b) =>
    cmpSet.has(b.behavior_idx) ? 3.4 : b.behavior_idx === state.focalBehaviorIdx ? 3.2 : 1.6
  );

  let hoveredBubbleIdx = null;
  canvas.onmouseleave = () => {
    hoveredBubbleIdx = null;
    hideBehUmlHoverCard();
  };

  state.quadrantChart = new Chart(ctx, {
    type: "bubble",
    data: {
      datasets: [
        {
          label: "Behaviors",
          data: bubbles,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: borderWidths,
          hoverRadius: 3,
        },
      ],
    },
    plugins: [quadrantBgPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onHover: (_e, els) => {
        canvas.style.cursor = els && els.length ? "pointer" : "default";
        if (!els || !els.length) {
          if (hoveredBubbleIdx !== null) {
            hoveredBubbleIdx = null;
            hideBehUmlHoverCard();
          }
          return;
        }
        const el = els[0];
        const bPoint = bubbles[el.index];
        const beh = bPoint ? findBehaviorByIdx(bPoint.behavior_idx) : null;
        if (!beh || !beh.dag) {
          if (hoveredBubbleIdx !== null) {
            hoveredBubbleIdx = null;
            hideBehUmlHoverCard();
          }
          return;
        }
        if (hoveredBubbleIdx !== beh.behavior_idx) {
          hoveredBubbleIdx = beh.behavior_idx;
          const cRect = canvas.getBoundingClientRect();
          const ptX = cRect.left + el.element.x;
          const ptY = cRect.top + el.element.y;
          const virtualAnchor = {
            getBoundingClientRect: () => ({
              left: ptX - 12,
              right: ptX + 12,
              top: ptY - 12,
              bottom: ptY + 12,
              width: 24,
              height: 24,
            }),
          };
          showBehUmlHoverCard(beh, virtualAnchor);
        }
      },
      onClick: (_e, els) => {
        if (!els || !els.length) return;
        const b = bubbles[els[0].index];
        if (!b) return;
        if (state.netCompareMode) {
          const idx = b.behavior_idx;
          const pos = state.netCompareSelected.indexOf(idx);
          if (pos >= 0) {
            state.netCompareSelected.splice(pos, 1);
          } else if (state.netCompareSelected.length < 2) {
            state.netCompareSelected.push(idx);
          } else {
            state.netCompareSelected = [state.netCompareSelected[1], idx];
          }
          updateNetCompareUi();
          updateQuadrantSelectionOnly();
          return;
        }
        if (state.focalBehaviorIdx === b.behavior_idx) {
          openBehaviorPopup(b.behavior_idx, true);
        } else {
          setFocalBehavior(b.behavior_idx);
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => {
              const b = items[0].raw;
              return `${b.id} — ${b.short_flow}`;
            },
            label: (item) => {
              const b = item.raw;
              return `S: ${b.y} PE (${b.support_pct}%) | TC: ${formatTC(b.x)}`;
            },
            afterLabel: (item) => {
              const b = item.raw;
              const imp = Number(b.improvement || 0);
              const impStr =
                imp > 0
                  ? `⚡ Impatto (TC̄−TC): Velocizza +${formatTC(imp)}`
                  : imp < 0
                  ? `🐢 Impatto (TC̄−TC): Rallenta ${formatTC(imp)}`
                  : `Impatto (TC̄−TC): Neutro`;
              const qName =
                b.quadrant === "critical_bottleneck"
                  ? "🚨 Collo di Bottiglia Critico"
                  : b.quadrant === "fast_pillar"
                  ? "🚀 Pilastro Veloce"
                  : b.quadrant === "rare_anomaly"
                  ? "⚠️ Anomalia Rara Lenta"
                  : "💡 Rapido di Nicchia";
              return `${impStr}\n${qName} (Click: seleziona | 2° click: pop-up UML)`;
            },
          },
        },
      },
      scales: {
        x: {
          min: axisMinX,
          max: axisMaxX,
          title: {
            display: true,
            text: S("page3_canvas_x_axis", "Tempo di Completamento Medio (TC) ➔ Più a destra = Più lento"),
            font: { size: 11.5, weight: "bold" },
          },
          ticks: { maxTicksLimit: 7, callback: (v) => formatTC(v) },
          grid: { display: false },
        },
        y: {
          type: "linear",
          min: axisMinY,
          max: axisMaxY,
          title: {
            display: true,
            text: S("page3_canvas_y_axis", "Supporto (S) ➔ Più in alto = Più frequente"),
            font: { size: 11.5, weight: "bold" },
          },
          ticks: {
            precision: 0,
            callback: (v) => (Number.isInteger(Number(v)) || v >= 1 ? Number(v).toLocaleString("it-IT") : ""),
          },
          grid: { display: false },
        },
      },
    },
  });
}

// ============================================================================
// UI EVENTS & TAB SWITCHING
// ============================================================================
function switchDashboardView(viewId, recordHistory = true) {
  if (!DASHBOARD_VIEWS.some((v) => v.id === viewId)) {
    viewId = "tab-regtree";
  }
  state.activeDashboardView = viewId;
  document.querySelectorAll(".dash-subnav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.subview === viewId);
  });
  DASHBOARD_VIEWS.forEach((v) => {
    document.getElementById(v.id)?.classList.toggle("hidden", v.id !== viewId);
  });

  if (viewId === "tab-regtree") {
    if (!state.rtData) {
      loadRegressionTree();
    } else {
      renderRegressionTree(true);
    }
  } else if (viewId === "tab-split-profile") {
    loadSplitProfile();
  } else if (viewId === "tab-cross-tree") {
    loadCrossTree();
  } else if (viewId === "tab-hierarchy") {
    loadInclusionHierarchy();
  }

  if (recordHistory) {
    pushAppHistory();
  }
}

function switchTab(tabId, recordHistory = true) {
  // Support direct navigation to subviews (e.g. from browser history)
  if (DASHBOARD_VIEWS.some((v) => v.id === tabId)) {
    state.activeDashboardView = tabId;
    tabId = "tab-dashboard";
  }
  state.activeTab = tabId;
  document.querySelectorAll(".main-tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });
  ["tab-behaviors", "tab-dashboard"].forEach((id) => {
    document.getElementById(id)?.classList.toggle("hidden", id !== tabId);
  });

  if (tabId === "tab-dashboard") {
    switchDashboardView(state.activeDashboardView || "tab-regtree", false);
  } else if (tabId === "tab-behaviors") {
    setTimeout(() => {
      if (state.quadrantChart) state.quadrantChart.resize();
    }, 50);
  }

  if (recordHistory) {
    pushAppHistory();
  }
}

function bindEvents() {
  document.querySelectorAll(".main-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab, true));
  });

  // Header Settings popover toggle
  const settingsBtn = document.getElementById("btn-toggle-settings");
  const settingsPop = document.getElementById("settings-popover");
  const closeSettings = () => {
    settingsPop?.classList.add("hidden");
    settingsBtn?.setAttribute("aria-expanded", "false");
  };
  settingsBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = settingsPop?.classList.contains("hidden");
    settingsPop?.classList.toggle("hidden", !isHidden);
    settingsBtn.setAttribute("aria-expanded", String(Boolean(isHidden)));
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#settings-menu-wrap")) closeSettings();
  });

  document.getElementById("select-unit-fmt").addEventListener("change", (e) => {
    state.unitFmt = e.target.value;
    refreshAll(false);
  });

  // Unified Abstraction Tree Modal trigger
  document.getElementById("btn-open-abstraction-modal")?.addEventListener("click", () => {
    state.absDropdownOpen = false;
    openAbstractionModal();
  });
  document.getElementById("insp-cfg-hover-wrap")?.addEventListener("mouseenter", () => {
    const popEl = document.getElementById("insp-cfg-tree-popover");
    if (popEl) requestAnimationFrame(() => drawAbstractionDagArrows(popEl));
  });
  document.getElementById("insp-cfg-pill")?.addEventListener("click", () => {
    closeBehaviorPopup(false);
    state.absDropdownOpen = false;
    openAbstractionModal();
  });
  document.getElementById("btn-close-abstraction-modal")?.addEventListener("click", closeAbstractionModal);
  document.getElementById("abstraction-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "abstraction-modal") closeAbstractionModal();
  });

  // Page 1 right-edge vertical flap ("aletta") for collapsible distribution/filter panel
  document.getElementById("page1-filter-flap")?.addEventListener("click", () => {
    setPage1FilterCollapsed(!state.page1FilterCollapsed);
  });
  document.getElementById("btn-toggle-page1-filter")?.addEventListener("click", () => {
    setPage1FilterCollapsed(!state.page1FilterCollapsed);
  });
  document.getElementById("btn-collapse-page1-filter")?.addEventListener("click", () => {
    setPage1FilterCollapsed(true);
  });

  // Behavior distribution threshold slider (1% .. 99%, step 1%)
  let threshTimer = null;
  const threshSlider = document.getElementById("input-beh-threshold");
  const threshVal = document.getElementById("beh-threshold-val");
  threshSlider?.addEventListener("input", (e) => {
    const val = Math.max(0.1, Math.min(2.5, Number(e.target.value) || 1.0));
    if (threshVal) threshVal.textContent = `${val.toFixed(1)}σ`;
    state.behKSigma = val;
    clearTimeout(threshTimer);
    threshTimer = setTimeout(() => {
      loadBehaviorDistributionAndList();
    }, 70);
  });

  ["low", "mid", "high"].forEach((zk) => {
    document.getElementById(`bcard-${zk}`)?.addEventListener("click", () => toggleBehZone(zk));
  });

  document.getElementById("btn-reset-beh-zones")?.addEventListener("click", () => {
    state.activeBehZones = ["low", "mid", "high"];
    ["low", "mid", "high"].forEach((zk) => document.getElementById(`bcard-${zk}`)?.classList.add("active"));
    if (state.behDistData) {
      renderBehaviorDistributionChart(state.behDistData);
      renderBehaviorsTable();
    }
    pushAppHistory();
  });

  document.getElementById("btn-goto-behaviors-list")?.addEventListener("click", () => {
    switchTab("tab-behaviors", true);
  });

  document.getElementById("beh-group-by-zone-chk")?.addEventListener("change", (e) => {
    state.behGroupByZone = Boolean(e.target.checked);
    renderBehaviorsTable();
  });

  // Page 2: search + table header sorting
  document.getElementById("beh-search").addEventListener("input", (e) => {
    state.behSearch = e.target.value;
    renderBehaviorsTable();
  });

  document.querySelectorAll("#behaviors-table th.sortable-th").forEach((th) => {
    th.addEventListener("click", (e) => {
      if (e.target.closest(".info-tip-wrap")) return;
      const col = th.dataset.sort;
      if (state.behSortBy === col) {
        state.behSortDir = state.behSortDir === "desc" ? "asc" : "desc";
      } else {
        state.behSortBy = col;
        state.behSortDir = col === "id" ? "asc" : "desc";
      }
      renderBehaviorsTable();
    });
  });

  // Single Behavior pop-up modal controls
  document.getElementById("btn-close-beh-popup")?.addEventListener("click", () => closeBehaviorPopup(true));
  document.getElementById("behavior-popup-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "behavior-popup-modal") closeBehaviorPopup(true);
  });

  // Comparison modal controls
  document.getElementById("btn-open-compare")?.addEventListener("click", () => runBehaviorComparison());
  document.getElementById("btn-close-compare-modal")?.addEventListener("click", closeCompareModal);
  document.getElementById("compare-popup-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "compare-popup-modal") closeCompareModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!document.getElementById("compare-popup-modal")?.classList.contains("hidden")) {
        closeCompareModal();
      } else if (!document.getElementById("abstraction-modal")?.classList.contains("hidden")) {
        closeAbstractionModal();
      } else if (state.popupBehaviorIdx !== null) {
        closeBehaviorPopup(true);
      }
    }
  });

  // Situation Table search & pagination (optional if Situation Table is hidden/removed)
  let peTimer = null;
  document.getElementById("pe-search")?.addEventListener("input", (e) => {
    clearTimeout(peTimer);
    peTimer = setTimeout(() => {
      state.peSearch = e.target.value;
      state.peOffset = 0;
      loadSituationTable();
    }, 200);
  });

  document.getElementById("pe-prev-page")?.addEventListener("click", () => {
    state.peOffset = Math.max(0, state.peOffset - state.peLimit);
    loadSituationTable();
  });

  document.getElementById("pe-next-page")?.addEventListener("click", () => {
    state.peOffset += state.peLimit;
    loadSituationTable();
  });

  // Page 3: Ego-Network controls (slider 2..10, Compare mode, Zone filters)
  document.getElementById("select-focal-beh")?.addEventListener("change", (e) => {
    setFocalBehavior(Number(e.target.value));
  });

  const focalSlider = document.getElementById("input-focal-topn");
  const focalVal = document.getElementById("focal-topn-val");
  focalSlider?.addEventListener("input", (e) => {
    const n = Math.max(2, Math.min(10, Number(e.target.value) || 5));
    state.focalTopN = n;
    if (focalVal) focalVal.textContent = String(n);
    if (state.visualData) renderBehaviorNetworkGraph(state.visualData);
  });

  document.getElementById("chk-nav-exclude-redundant")?.addEventListener("change", (e) => {
    state.navExcludeRedundant = Boolean(e.target.checked);
    const activePath =
      state.netNavPath && state.netNavPath.length
        ? state.netNavPath
        : [state.focalBehaviorIdx !== null && state.focalBehaviorIdx !== undefined ? state.focalBehaviorIdx : 0];
    loadNavigationStep(activePath);
  });

  document.getElementById("btn-net-compare-mode")?.addEventListener("click", () => {
    state.netCompareMode = !state.netCompareMode;
    if (!state.netCompareMode) {
      state.netCompareSelected = [];
    }
    updateNetCompareUi();
    updateQuadrantSelectionOnly();
  });

  document.getElementById("btn-net-nav-steps")?.addEventListener("click", () => {
    openNavStepsModal();
  });
  document.getElementById("btn-close-nav-steps-modal")?.addEventListener("click", closeNavStepsModal);
  document.getElementById("nav-steps-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "nav-steps-modal") closeNavStepsModal();
  });

  document.getElementById("btn-net-cancel-compare")?.addEventListener("click", () => {
    state.netCompareMode = false;
    state.netCompareSelected = [];
    updateNetCompareUi();
    updateQuadrantSelectionOnly();
  });

  document.getElementById("btn-net-launch-compare")?.addEventListener("click", () => {
    if (state.netCompareSelected.length === 2) {
      runBehaviorComparison(state.netCompareSelected);
    }
  });

  document.querySelectorAll(".vis-zone-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      const z = btn.dataset.zone;
      const idx = state.visZonesFilter.indexOf(z);
      if (idx >= 0) {
        if (state.visZonesFilter.length > 1) state.visZonesFilter.splice(idx, 1);
      } else {
        state.visZonesFilter.push(z);
      }
      document.querySelectorAll(".vis-zone-filter").forEach((b) => {
        b.classList.toggle("active", state.visZonesFilter.includes(b.dataset.zone));
      });
      if (state.visualData) {
        renderBehaviorNetworkGraph(state.visualData);
      }
    });
  });

  // Strategic Map: Quadrant zoom filter (synchronized with Behaviors table!)
  document.getElementById("btn-group-by-quadrant")?.addEventListener("click", (e) => {
    state.behGroupByQuadrant = !state.behGroupByQuadrant;
    const btn = e.currentTarget;
    btn.classList.toggle("active", state.behGroupByQuadrant);
    btn.setAttribute("aria-pressed", String(state.behGroupByQuadrant));
    renderBehaviorsTable();
  });

  document.querySelectorAll("#quadrant-filter-strip .quad-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const q = btn.dataset.quad;
      state.quadrantFilter = state.quadrantFilter === q && q !== "all" ? "all" : q;
      document.querySelectorAll("#quadrant-filter-strip .quad-filter-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.quad === state.quadrantFilter);
      });
      if (state.visualData) renderQuadrantBubbleChart(state.visualData);
      renderBehaviorsTable();
    });
  });

  // Quick jump from Behavior Detail modal to Regression Tree (forced root)
  document.getElementById("insp-btn-open-regtree")?.addEventListener("click", () => {
    const bIdx = state.popupBehaviorIdx;
    closeBehaviorPopup(false);
    if (bIdx !== null && bIdx !== undefined) {
      state.rtForcedRoot = String(bIdx);
      state.rtData = null;
      state.rtSelectedNodeId = null;
    }
    state.activeDashboardView = "tab-regtree";
    switchTab("tab-dashboard", true);
  });

  // Regression Tree (Vista 1), Profilo Split (Vista 2), Cross-Config Tree (Vista 3) controls
  bindRegressionTreeControls();

  // Loader Modal
  const modal = document.getElementById("loader-modal");
  document.getElementById("btn-open-loader")?.addEventListener("click", () => {
    document.getElementById("settings-popover")?.classList.add("hidden");
    document.getElementById("btn-toggle-settings")?.setAttribute("aria-expanded", "false");
    modal.classList.remove("hidden");
  });
  document.getElementById("btn-close-modal").addEventListener("click", () => modal.classList.add("hidden"));

  document.getElementById("btn-load-folder").addEventListener("click", async () => {
    const folder = document.getElementById("input-folder-path").value.trim();
    const msg = document.getElementById("loader-status-msg");
    msg.textContent = "Caricamento...";
    const res = await fetch("/api/reload-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
    const out = await res.json();
    if (out.status === "ok") {
      msg.textContent = "✅ Caricato!";
      state.checkedBehaviorIndices.clear();
      state.netCompareSelected = [];
      state.focalBehaviorIdx = null;
      await loadMetadata();
      await refreshAll(true);
      setTimeout(() => modal.classList.add("hidden"), 500);
    } else {
      msg.textContent = `❌ ${out.message}`;
    }
  });

  document.getElementById("btn-upload-files").addEventListener("click", async () => {
    const inp = document.getElementById("input-upload-files");
    if (!inp.files.length) return;
    const fd = new FormData();
    Array.from(inp.files).forEach((f) => fd.append("files", f));
    const res = await fetch("/api/upload-bundle", { method: "POST", body: fd });
    const out = await res.json();
    if (out.status === "ok") {
      state.checkedBehaviorIndices.clear();
      state.netCompareSelected = [];
      state.focalBehaviorIdx = null;
      await loadMetadata();
      await refreshAll(true);
      modal.classList.add("hidden");
    }
  });

  // Focal behavior custom dropdown toggle
  const focalTrig = document.getElementById("focal-beh-dd-trigger");
  const focalMenu = document.getElementById("focal-beh-dd-menu");
  focalTrig?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = focalMenu?.classList.contains("hidden");
    focalMenu?.classList.toggle("hidden", !isHidden);
    focalTrig.setAttribute("aria-expanded", String(Boolean(isHidden)));
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#focal-beh-dropdown-wrap")) {
      focalMenu?.classList.add("hidden");
      focalTrig?.setAttribute("aria-expanded", "false");
    }
  });

  // Hierarchy controls (Hourglass / Ego-Graph)
  document.getElementById("hier-min-support")?.addEventListener("change", () => loadInclusionHierarchy());
  document.getElementById("hier-rel-filter")?.addEventListener("change", () => loadInclusionHierarchy());
  document.getElementById("hier-search-id")?.addEventListener("input", () => renderHierSidebar());
  document.getElementById("hier-search-id")?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const q = (e.target.value || "").trim().toUpperCase();
    const nodes = state.hierarchyData?.nodes || [];
    const found = nodes.find((n) => (n.member_ids || []).some((id) => id.toUpperCase() === q) || n.label.toUpperCase().includes(q));
    if (found) {
      state.hierFocusNodeId = found.id;
      renderInclusionHierarchy(true);
    }
  });
  document.querySelectorAll("#hier-depth-filter .hier-pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#hier-depth-filter .hier-pill-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.hierDepthMode = btn.dataset.depth || "1";
      renderHierHourglass(true);
    });
  });
  document.querySelectorAll("#hier-sb-tabs .hier-sb-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#hier-sb-tabs .hier-sb-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.hierSidebarMode = btn.dataset.mode || "roots";
      renderHierSidebar();
    });
  });
  bindHierPanZoom();

  // Cross-config rich dropdown controls (Modifica 2)
  const crossTrig = document.getElementById("cross-beh-dd-trigger");
  const crossMenu = document.getElementById("cross-beh-dd-menu");
  crossTrig?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = crossMenu?.classList.contains("hidden");
    crossMenu?.classList.toggle("hidden", !isHidden);
    crossTrig.setAttribute("aria-expanded", String(Boolean(isHidden)));
    hideBehUmlHoverCard();
  });
  crossTrig?.addEventListener("mouseenter", () => {
    if (!crossMenu?.classList.contains("hidden")) return;
    const b = findBehaviorByIdx(state.crossBehIdx);
    if (b) showBehUmlHoverCard(b, crossTrig, "left", crossTrig);
  });
  crossTrig?.addEventListener("mouseleave", () => {
    hideBehUmlHoverCard();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#cross-beh-dropdown-wrap")) {
      if (crossMenu && !crossMenu.classList.contains("hidden")) {
        crossMenu.classList.add("hidden");
        crossTrig?.setAttribute("aria-expanded", "false");
        hideBehUmlHoverCard();
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (crossMenu && !crossMenu.classList.contains("hidden")) {
        crossMenu.classList.add("hidden");
        crossTrig?.setAttribute("aria-expanded", "false");
        hideBehUmlHoverCard();
      }
    }
  });
  document.getElementById("btn-cross-show-more")?.addEventListener("click", () => {
    loadCrossConfigAnalysis(false);
  });
}

// ============================================================================
// DASHBOARD SUBVIEW 3: GERARCHIA DI INCLUSIONE (VISTA CLESSIDRA / EGO-GRAFO)
// ============================================================================
function bindHierPanZoom() {
  const svg = document.getElementById("hier-hourglass-svg");
  if (!svg || svg.dataset.pzBound) return;
  svg.dataset.pzBound = "1";
  let dragging = false;
  let sx = 0;
  let sy = 0;
  svg.addEventListener("mousedown", (e) => {
    if (e.target.closest(".hier-node") || e.target.closest(".hier-edge")) return;
    dragging = true;
    sx = e.clientX - (state.hierTx || 0);
    sy = e.clientY - (state.hierTy || 0);
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    state.hierTx = e.clientX - sx;
    state.hierTy = e.clientY - sy;
    applyHierTransform();
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
  });
  document.getElementById("hier-btn-z-in")?.addEventListener("click", () => {
    state.hierScale = Math.min(2.2, (state.hierScale || 1) * 1.18);
    applyHierTransform();
  });
  document.getElementById("hier-btn-z-out")?.addEventListener("click", () => {
    state.hierScale = Math.max(0.25, (state.hierScale || 1) * 0.85);
    applyHierTransform();
  });
  document.getElementById("hier-btn-z-reset")?.addEventListener("click", () => {
    renderHierHourglass(true);
  });
}

function applyHierTransform() {
  const vp = document.getElementById("hier-viewport");
  if (!vp) return;
  const tx = state.hierTx || 0;
  const ty = state.hierTy || 0;
  const sc = state.hierScale || 1;
  vp.setAttribute("transform", `translate(${tx.toFixed(1)},${ty.toFixed(1)}) scale(${sc.toFixed(3)})`);
}

function buildHierAdjacency(nodes, edges) {
  const parents = new Map();
  const children = new Map();
  nodes.forEach((n) => {
    parents.set(n.id, []);
    children.set(n.id, []);
  });
  edges.forEach((e) => {
    // source => target: source is more specific (sub-behavior), target is more general (super-behavior)
    if (parents.has(e.source)) parents.get(e.source).push({ id: e.target, edge: e });
    if (children.has(e.target)) children.get(e.target).push({ id: e.source, edge: e });
  });
  return { parents, children };
}

function countHierDescendants(startId, children) {
  const seen = new Set();
  const q = [startId];
  while (q.length) {
    const u = q.shift();
    (children.get(u) || []).forEach((c) => {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        q.push(c.id);
      }
    });
  }
  return seen.size;
}

function getHierActiveMember(node) {
  const members =
    node && node.members && node.members.length
      ? node.members
      : [{ idx: node.rep_idx, id: node.label, TC: node.TC, dag: node.dag }];
  if (!state.hierActiveMemberByGroup) state.hierActiveMemberByGroup = {};
  const savedIdx = state.hierActiveMemberByGroup[node.id];
  const found = members.find((m) => m.idx === savedIdx);
  return found || members[0];
}

async function loadInclusionHierarchy() {
  const minSup = Number(document.getElementById("hier-min-support")?.value || 0);
  const relFilter = document.getElementById("hier-rel-filter")?.value || "all";
  const res = await fetch(
    `/api/inclusion-hierarchy?cfg_idx=${state.cfgIdx}&min_support=${minSup}&relation_filter=${relFilter}`
  );
  const data = await res.json();
  if (data.status !== "ok") return;
  state.hierarchyData = data;
  state.hierFocusNodeId = null;
  state.hierActiveMemberByGroup = {};
  if (!state.hierDepthMode) state.hierDepthMode = "1";
  if (!state.hierSidebarMode) state.hierSidebarMode = "roots";
  renderInclusionHierarchy(true);
}

function renderInclusionHierarchy(resetView = true) {
  const data = state.hierarchyData;
  const statsEl = document.getElementById("hier-stats-badge");
  const emptyEl = document.getElementById("hierarchy-empty-msg");
  const svgEl = document.getElementById("hier-hourglass-svg");
  const bannerEl = document.getElementById("hier-focus-banner");
  if (!data) return;

  const st = data.stats || {};
  if (statsEl) {
    statsEl.textContent = `Nodi: ${st.total_nodes || 0} · Strutturali: ${st.structural || 0} · Empiriche: ${st.empirical || 0} · Gruppi equivalenti: ${st.equivalent_groups || 0}`;
  }

  const nodes = data.nodes || [];
  const edges = data.edges || [];
  if (!nodes.length) {
    emptyEl?.classList.remove("hidden");
    if (svgEl) svgEl.style.display = "none";
    if (bannerEl) bannerEl.style.display = "none";
    const sb = document.getElementById("hier-sb-list");
    if (sb) sb.innerHTML = `<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">Nessun behavior</div>`;
    return;
  }

  emptyEl?.classList.add("hidden");
  if (svgEl) svgEl.style.display = "block";
  if (bannerEl) bannerEl.style.display = "flex";

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const { parents, children } = buildHierAdjacency(nodes, edges);

  if (!state.hierFocusNodeId || !nodeMap.has(state.hierFocusNodeId)) {
    const richMiddle = nodes.find(
      (n) => (parents.get(n.id)?.length || 0) > 0 && (children.get(n.id)?.length || 0) >= 2
    );
    const topRoot = [...nodes]
      .filter((n) => (parents.get(n.id)?.length || 0) === 0 && (children.get(n.id)?.length || 0) > 0)
      .sort((a, b) => countHierDescendants(b.id, children) - countHierDescendants(a.id, children) || b.S - a.S)[0];
    state.hierFocusNodeId = (richMiddle || topRoot || nodes[0]).id;
  }

  renderHierSidebar();
  renderHierHourglass(resetView);
}

function renderHierSidebar() {
  const data = state.hierarchyData;
  const listEl = document.getElementById("hier-sb-list");
  if (!data || !listEl) return;

  const nodes = data.nodes || [];
  const edges = data.edges || [];
  const { parents, children } = buildHierAdjacency(nodes, edges);
  const q = (document.getElementById("hier-search-id")?.value || "").trim().toLowerCase();
  const mode = state.hierSidebarMode || "roots";

  let list = nodes.filter((n) => {
    if (q) {
      const match =
        n.label.toLowerCase().includes(q) ||
        (n.member_ids || []).some((id) => id.toLowerCase().includes(q));
      if (!match) return false;
    }
    if (mode === "roots" && !q) {
      return (parents.get(n.id)?.length || 0) === 0 && (children.get(n.id)?.length || 0) > 0;
    }
    return true;
  });

  if (mode === "roots" && !q) {
    list.sort((a, b) => countHierDescendants(b.id, children) - countHierDescendants(a.id, children) || b.S - a.S);
  } else {
    list.sort((a, b) => b.S - a.S);
  }

  if (!list.length) {
    listEl.innerHTML = `<div style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">Nessun behavior trovato</div>`;
    return;
  }

  listEl.innerHTML = list
    .map((n) => {
      const up = parents.get(n.id)?.length || 0;
      const dn = children.get(n.id)?.length || 0;
      const active = n.id === state.hierFocusNodeId ? "active" : "";
      const eq = n.is_equivalent_group ? `<span class="hier-sb-eq" title="Behavior equivalenti (stesse PE)">⇔</span>` : "";
      const dispLabel = n.is_equivalent_group && (n.member_ids || []).length > 1
        ? n.member_ids.join(" ⇔ ")
        : n.label;
      return `
        <div class="hier-sb-item ${active}" data-id="${escapeXml(n.id)}">
          <div class="hier-sb-row1">
            <span class="hier-sb-id">${escapeXml(dispLabel)} ${eq}</span>
            <span class="hier-sb-counts">
              ${up ? `<span class="hier-cnt-up" title="Sovra-behavior diretti">↑${up}</span>` : ""}
              ${dn ? `<span class="hier-cnt-dn" title="Sotto-behavior diretti">↓${dn}</span>` : ""}
            </span>
          </div>
          <div class="hier-sb-meta">
            <span>S: <b>${n.S} PE</b> (${n.support_pct}%)</span>
            <span>TC: <b>${formatTC(n.TC)}</b></span>
          </div>
        </div>`;
    })
    .join("");

  listEl.querySelectorAll(".hier-sb-item").forEach((it) => {
    it.addEventListener("click", () => {
      state.hierFocusNodeId = it.dataset.id;
      renderInclusionHierarchy(true);
    });
  });
}

function renderHierHourglass(resetView = false) {
  const data = state.hierarchyData;
  const svgEl = document.getElementById("hier-hourglass-svg");
  const vp = document.getElementById("hier-viewport");
  const bannerEl = document.getElementById("hier-focus-banner");
  if (!data || !svgEl || !vp) return;

  const nodes = data.nodes || [];
  const edges = data.edges || [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const fid = state.hierFocusNodeId;
  const fnode = nodeMap.get(fid);
  if (!fnode) return;

  const { parents, children } = buildHierAdjacency(nodes, edges);
  const maxDepth = (state.hierDepthMode || "1") === "1" ? 1 : 99;

  const levelOf = new Map([[fid, 0]]);
  const visibleEdges = [];
  const edgeSeen = new Set();

  // BFS UP (super-behaviors: more general)
  const qUp = [{ id: fid, d: 0 }];
  while (qUp.length) {
    const { id, d } = qUp.shift();
    if (d >= maxDepth) continue;
    (parents.get(id) || []).forEach((p) => {
      if (!levelOf.has(p.id) || levelOf.get(p.id) > -(d + 1)) {
        levelOf.set(p.id, -(d + 1));
        qUp.push({ id: p.id, d: d + 1 });
      }
      if (!edgeSeen.has(p.edge.id)) {
        edgeSeen.add(p.edge.id);
        visibleEdges.push(p.edge);
      }
    });
  }

  // BFS DOWN (sub-behaviors: more specific)
  const qDn = [{ id: fid, d: 0 }];
  while (qDn.length) {
    const { id, d } = qDn.shift();
    if (d >= maxDepth) continue;
    (children.get(id) || []).forEach((c) => {
      if (!levelOf.has(c.id) || levelOf.get(c.id) < d + 1) {
        levelOf.set(c.id, d + 1);
        qDn.push({ id: c.id, d: d + 1 });
      }
      if (!edgeSeen.has(c.edge.id)) {
        edgeSeen.add(c.edge.id);
        visibleEdges.push(c.edge);
      }
    });
  }

  const byLevel = new Map();
  levelOf.forEach((lv, id) => {
    if (!byLevel.has(lv)) byLevel.set(lv, []);
    byLevel.get(lv).push(nodeMap.get(id));
  });
  const levels = [...byLevel.keys()].sort((a, b) => a - b);

  // Update focus banner
  const upCnt = [...levelOf.values()].filter((v) => v < 0).length;
  const dnCnt = [...levelOf.values()].filter((v) => v > 0).length;
  const focusMembers =
    fnode.members && fnode.members.length
      ? fnode.members
      : [{ idx: fnode.rep_idx, id: fnode.label, TC: fnode.TC, dag: fnode.dag }];
  const focusIsEq = focusMembers.length > 1;
  const focusActive = getHierActiveMember(fnode);
  const focusTitle = focusIsEq ? focusMembers.map((m) => m.id).join(" ⇔ ") : fnode.label;
  if (bannerEl) {
    const actionBtnsHtml = focusIsEq
      ? `<button type="button" class="btn btn-xs btn-primary" id="hier-open-detail-btn">Dettaglio ${escapeXml(focusActive.id)}</button>
         <button type="button" class="btn btn-xs" id="hier-eq-compare-btn" title="Confronta i behavior equivalenti">Confronta ${escapeXml(focusMembers[0].id)} ⇔ ${escapeXml(focusMembers[1].id)}</button>`
      : `<button type="button" class="btn btn-xs btn-primary" id="hier-open-detail-btn">Dettaglio ${escapeXml(fnode.label)}</button>`;

    bannerEl.innerHTML = `
      <div class="hier-focus-info">
        <span>Focus:</span>
        <span class="hier-focus-chip" ${focusIsEq ? 'style="background:#7c3aed;"' : ""}>${escapeXml(focusTitle)}</span>
        <span>S: <b>${fnode.S} PE</b> (${fnode.support_pct}%) · TC: <b>${formatTC(focusActive.TC)}</b></span>
        <span style="color:#0369a1;font-weight:700;">↑ ${upCnt} Sovra-behavior</span>
        <span style="color:#1d4ed8;font-weight:700;">↓ ${dnCnt} Sotto-behavior</span>
      </div>
      <div class="hier-focus-actions">
        <span class="hier-focus-hint">Clicca un nodo per centrarlo · Clicca una freccia per Confronta 2×2</span>
        ${actionBtnsHtml}
      </div>`;
    document.getElementById("hier-open-detail-btn")?.addEventListener("click", () => {
      openBehaviorPopup(focusActive.idx, true);
    });
    document.getElementById("hier-eq-compare-btn")?.addEventListener("click", () => {
      runBehaviorComparison([focusMembers[0].idx, focusMembers[1].idx]);
    });
  }

  // Uniform single-card layout (topology & spacing unchanged even for equivalent groups)
  const cardW = 236;
  const cardH = 112;
  const focusW = 276;
  const focusH = 126;
  const gapX = 26;
  const gapY = 74;
  const coords = new Map();

  let curY = 34;
  let minX = Infinity;
  let maxX = -Infinity;
  levels.forEach((lv) => {
    const arr = byLevel.get(lv).sort((a, b) => b.S - a.S);
    const isFocus = lv === 0;
    const w = isFocus ? focusW : cardW;
    const h = isFocus ? focusH : cardH;
    const rowW = arr.length * w + Math.max(0, arr.length - 1) * gapX;
    const startX = -rowW / 2;
    arr.forEach((n, idx) => {
      const x = startX + idx * (w + gapX);
      coords.set(n.id, { x, y: curY, w, h, lv });
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x + w);
    });
    curY += h + gapY;
  });

  let svgHtml = "";
  let extraDefs = "";

  // Level labels on the left
  levels.forEach((lv) => {
    const sample = coords.get(byLevel.get(lv)[0].id);
    const lbl =
      lv === 0
        ? "BEHAVIOR SELEZIONATO"
        : lv < 0
        ? `SOVRA-BEHAVIOR (liv. ${Math.abs(lv)})`
        : `SOTTO-BEHAVIOR (liv. ${lv})`;
    const col = lv === 0 ? "#2563eb" : "#94a3b8";
    svgHtml += `<text x="${(minX - 18).toFixed(1)}" y="${(sample.y + sample.h / 2).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="700" fill="${col}" letter-spacing="0.04em">${lbl}</text>`;
  });

  // Edges (source = sub-behavior below, target = super-behavior above)
  visibleEdges.forEach((e) => {
    const a = coords.get(e.source);
    const b = coords.get(e.target);
    if (!a || !b) return;
    const srcNode = nodeMap.get(e.source);
    const tgtNode = nodeMap.get(e.target);
    const srcAct = srcNode ? getHierActiveMember(srcNode) : { idx: e.source_idx, id: e.source_label };
    const tgtAct = tgtNode ? getHierActiveMember(tgtNode) : { idx: e.target_idx, id: e.target_label };
    const sx = a.x + a.w / 2;
    const sy = a.y;
    const tx = b.x + b.w / 2;
    const ty = b.y + b.h;
    const cy1 = sy - 34;
    const cy2 = ty + 34;
    const isStruct = e.relation_type === "structural";
    const col = isStruct ? "#2563eb" : "#ea580c";
    const dash = isStruct ? "" : 'stroke-dasharray="6,4"';
    const marker = isStruct ? "url(#hier-arr-blue)" : "url(#hier-arr-orange)";
    const mx = (sx + tx) / 2;
    const my = (sy + ty) / 2;
    svgHtml += `
      <g class="hier-edge" data-src-idx="${srcAct.idx}" data-tgt-idx="${tgtAct.idx}">
        <title>Clicca per confrontare ${escapeXml(srcAct.id)} e ${escapeXml(tgtAct.id)} (${isStruct ? "Strutturale" : "Solo empirica"})</title>
        <path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${cy1.toFixed(1)}, ${tx.toFixed(1)} ${cy2.toFixed(1)}, ${tx.toFixed(1)} ${(ty + 4).toFixed(1)}" fill="none" stroke="${col}" stroke-width="${isStruct ? 2.2 : 1.8}" ${dash} marker-end="${marker}"/>
        <rect x="${(mx - 22).toFixed(1)}" y="${(my - 9).toFixed(1)}" width="44" height="18" rx="9" fill="#ffffff" stroke="${col}" stroke-width="1"/>
        <text x="${mx.toFixed(1)}" y="${(my + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${col}">${e.share_pct}%</text>
      </g>`;
  });

  // Nodes: single card for all nodes; equivalent groups get a segmented control toggle in header
  coords.forEach((c, id) => {
    const n = nodeMap.get(id);
    const isFocus = c.lv === 0;
    const up = parents.get(id)?.length || 0;
    const dn = children.get(id)?.length || 0;
    const members = n.members && n.members.length > 1 ? n.members : null;
    const activeM = getHierActiveMember(n);
    const isEq = Boolean(members);

    const borderCol = isFocus ? (isEq ? "#6d28d9" : "#2563eb") : isEq ? "#7c3aed" : "#cbd5e1";
    const bgCol = isFocus ? (isEq ? "#f3e8ff" : "#eff6ff") : isEq ? "#faf5ff" : "#ffffff";
    const sw = isFocus ? 2.6 : isEq ? 1.8 : 1.4;

    const mini = buildMiniUmlInnerSvg(activeM, `hr${id.replace(/[^a-zA-Z0-9]/g, "")}m${activeM.idx}`, 4, 3);
    if (mini.defs) extraDefs += mini.defs;
    const availW = c.w - 20;
    const availH = c.h - 52;
    const mScale = Math.min(1, availW / Math.max(1, mini.width), availH / Math.max(1, mini.height));
    const mOx = c.x + 10 + (availW - mini.width * mScale) / 2;
    const mOy = c.y + 32 + (availH - mini.height * mScale) / 2;

    svgHtml += `<g class="hier-node" data-id="${escapeXml(id)}" data-active-idx="${activeM.idx}">`;
    svgHtml += `<title>${isFocus ? "Clicca per aprire il dettaglio di " + escapeXml(activeM.id) : "Clicca per centrare " + escapeXml(activeM.id)}</title>`;
    svgHtml += `<rect class="hier-card-bg" x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" width="${c.w}" height="${c.h}" rx="11" fill="${bgCol}" stroke="${borderCol}" stroke-width="${sw}"/>`;

    if (isEq) {
      const segW = c.w - 118;
      const segBtns = members
        .map(
          (m) =>
            `<button type="button" class="hier-eq-seg-btn ${m.idx === activeM.idx ? "active" : ""}" data-gid="${escapeXml(id)}" data-midx="${m.idx}" title="Mostra ${escapeXml(m.id)}">${escapeXml(m.id)}</button>`
        )
        .join("");
      svgHtml += `<foreignObject x="${(c.x + 8).toFixed(1)}" y="${(c.y + 6).toFixed(1)}" width="${segW}" height="24">
        <div xmlns="http://www.w3.org/1999/xhtml" class="hier-eq-seg-wrap">${segBtns}</div>
      </foreignObject>`;
    } else {
      svgHtml += `<text x="${(c.x + 12).toFixed(1)}" y="${(c.y + 21).toFixed(1)}" font-size="${isFocus ? 13.5 : 12.5}" font-weight="800" fill="#0f172a">${escapeXml(n.label)}</text>`;
    }

    svgHtml += `<text x="${(c.x + c.w - 10).toFixed(1)}" y="${(c.y + 21).toFixed(1)}" text-anchor="end" font-size="10.2" font-weight="700" fill="#475569">${n.S} PE (${n.support_pct}%)</text>`;
    svgHtml += `<g transform="translate(${mOx.toFixed(1)},${mOy.toFixed(1)}) scale(${mScale.toFixed(3)})">${mini.inner}</g>`;
    svgHtml += `<text x="${(c.x + 12).toFixed(1)}" y="${(c.y + c.h - 8).toFixed(1)}" font-size="10" fill="#64748b">TC: ${escapeXml(formatTC(activeM.TC))}</text>`;
    svgHtml += `<text x="${(c.x + c.w - 12).toFixed(1)}" y="${(c.y + c.h - 8).toFixed(1)}" text-anchor="end" font-size="10" font-weight="700" fill="#64748b">↑${up} · ↓${dn}</text>`;
    svgHtml += `</g>`;
  });

  vp.innerHTML = (extraDefs ? `<defs>${extraDefs}</defs>` : "") + svgHtml;

  // Segmented control click: switch active behavior ONLY inside that card (no card click propagation)
  vp.querySelectorAll(".hier-eq-seg-btn").forEach((btn) => {
    btn.addEventListener("mousedown", (ev) => ev.stopPropagation());
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const gid = btn.dataset.gid;
      const midx = Number(btn.dataset.midx);
      if (!gid || Number.isNaN(midx)) return;
      if (!state.hierActiveMemberByGroup) state.hierActiveMemberByGroup = {};
      state.hierActiveMemberByGroup[gid] = midx;
      renderHierHourglass(false);
    });
  });

  vp.querySelectorAll(".hier-node").forEach((g) => {
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const nid = g.dataset.id;
      const activeIdx = Number(g.dataset.activeIdx);
      if (nid === state.hierFocusNodeId) {
        if (!Number.isNaN(activeIdx)) openBehaviorPopup(activeIdx, true);
      } else {
        state.hierFocusNodeId = nid;
        renderInclusionHierarchy(true);
      }
    });
  });

  vp.querySelectorAll(".hier-edge").forEach((g) => {
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const a = Number(g.dataset.srcIdx);
      const b = Number(g.dataset.tgtIdx);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        runBehaviorComparison([a, b]);
      }
    });
  });

  const doFit = () => {
    const rect = svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const bx = minX - 175;
    const bw = maxX - minX + 235;
    const bh = curY;
    const s = Math.min(1.05, (rect.width - 50) / Math.max(300, bw), (rect.height - 32) / Math.max(200, bh));
    state.hierScale = Math.max(0.32, s);
    state.hierTx = rect.width / 2 - (bx + bw / 2) * state.hierScale;
    state.hierTy = Math.max(14, (rect.height - bh * state.hierScale) / 2);
    applyHierTransform();
  };

  if (resetView) {
    const rect = svgEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      doFit();
    } else {
      requestAnimationFrame(doFit);
    }
  } else {
    applyHierTransform();
  }
}

// ============================================================================
// DASHBOARD SUBVIEW 4: ANALISI TRA LE CONFIGURAZIONI
// ============================================================================
function renderCrossBehaviorDropdown(behs) {
  const idEl = document.getElementById("cross-beh-dd-id");
  const miniEl = document.getElementById("cross-beh-dd-mini");
  const supEl = document.getElementById("cross-beh-dd-sup");
  const menu = document.getElementById("cross-beh-dd-menu");
  const trig = document.getElementById("cross-beh-dd-trigger");
  if (!menu) return;

  const activeBeh = behs.find((b) => b.behavior_idx === state.crossBehIdx) || behs[0];
  if (activeBeh) {
    if (idEl) idEl.textContent = activeBeh.id;
    if (miniEl) miniEl.innerHTML = buildMiniUmlPreviewSvg(activeBeh, 4, 2);
    if (supEl) supEl.textContent = `${activeBeh.S} PE`;
  }

  const sortedBehs = [...behs].sort((a, b) => b.S - a.S);
  menu.innerHTML = sortedBehs
    .map((b) => {
      const mini = buildMiniUmlPreviewSvg(b, 5, 3);
      return `<button type="button" class="cross-dd-item ${b.behavior_idx === state.crossBehIdx ? "active" : ""}" data-bidx="${b.behavior_idx}" role="option" aria-selected="${b.behavior_idx === state.crossBehIdx}">
        <span class="beh-id-badge">${escapeXml(b.id)}</span>
        <div class="cross-dd-item-mini">${mini}</div>
        <span class="cross-dd-item-sup">${b.S} PE</span>
      </button>`;
    })
    .join("");

  menu.onmouseleave = () => hideBehUmlHoverCard();

  menu.querySelectorAll(".cross-dd-item").forEach((btn) => {
    btn.addEventListener("mouseenter", () => {
      const b = findBehaviorByIdx(Number(btn.dataset.bidx));
      if (b) showBehUmlHoverCard(b, menu, "left", btn);
    });
    btn.addEventListener("click", () => {
      const bIdx = Number(btn.dataset.bidx);
      menu.classList.add("hidden");
      trig?.setAttribute("aria-expanded", "false");
      hideBehUmlHoverCard();
      state.crossBehIdx = bIdx;
      loadCrossConfigAnalysis(true);
    });
  });
}

async function loadCrossConfigAnalysis(reset = true) {
  const tbody = document.getElementById("cross-config-tbody");
  const moreWrap = document.getElementById("cross-config-more-wrap");
  if (!tbody) return;

  const behs = (state.behDistData && state.behDistData.behaviors) || [];
  if (behs.length) {
    const currIdx =
      state.crossBehIdx !== undefined && behs.some((b) => b.behavior_idx === state.crossBehIdx)
        ? state.crossBehIdx
        : behs[0]?.behavior_idx ?? 0;
    state.crossBehIdx = currIdx;
    if (reset || !document.getElementById("cross-beh-dd-menu")?.children.length) {
      renderCrossBehaviorDropdown(behs);
    }
  }

  if (reset) {
    state.crossOffset = 0;
    state.crossRows = [];
  }

  const limit = 25;
  const res = await fetch(
    `/api/cross-config-analysis?cfg_idx=${state.cfgIdx}&behavior_idx=${state.crossBehIdx || 0}&limit=${limit}&offset=${state.crossOffset || 0}`
  );
  const data = await res.json();
  if (data.status !== "ok") return;

  state.crossRows = [...(state.crossRows || []), ...(data.rows || [])];
  state.crossOffset = state.crossRows.length;

  if (!state.crossRows.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px;color:#64748b;">${S("dash_cross_empty", "Nessun behavior correlato trovato nelle altre configurazioni.")}</td></tr>`;
    moreWrap?.classList.add("hidden");
    return;
  }

  tbody.innerHTML = state.crossRows
    .map((r) => {
      const mini = buildMiniUmlPreviewSvg({ behavior_idx: r.other_behavior_idx, dag: r.dag }, 5, 2);
      return `<tr>
        <td><strong>γ #${r.other_cfg_idx}</strong> <code class="abs-tuple-code">(${r.other_cfg_tuple.join(",")})</code></td>
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="beh-id-badge">${r.other_behavior_id}</span>
            ${mini}
            <span class="muted-text" style="font-size:11px;">(${r.other_S} PE · ${r.shared_pe} condivise)</span>
          </div>
        </td>
        <td style="font-weight:800;font-variant-numeric:tabular-nums;">${r.jaccard_pct}%</td>
        <td><span class="cross-rel-badge ${r.relation}">${escapeXml(r.relation_label)}</span></td>
        <td style="text-align:right;">
          <button type="button" class="btn btn-xs btn-primary btn-cross-cmp" data-other-cfg="${r.other_cfg_idx}" data-other-beh="${r.other_behavior_idx}">Confronta</button>
        </td>
      </tr>`;
    })
    .join("");

  tbody.querySelectorAll(".btn-cross-cmp").forEach((btn) => {
    btn.addEventListener("click", () => {
      const oCfg = Number(btn.dataset.otherCfg);
      const oBeh = Number(btn.dataset.otherBeh);
      runBehaviorComparison([state.crossBehIdx || 0, oBeh], oCfg);
    });
  });

  moreWrap?.classList.toggle("hidden", !data.has_more);
}

// ============================================================================
// DASHBOARD VISTE 1, 2, 3: REGRESSION TREE (TC), PROFILO SPLIT, ALBERO CROSS-CONFIG
// ============================================================================
function bindTreePanZoom(svgId, vpId, pzState, ziId, zoId, zrId, onReset) {
  const svg = document.getElementById(svgId);
  if (!svg || svg.dataset.rtPzBound) return;
  svg.dataset.rtPzBound = "1";
  let dragging = false;
  let sx = 0;
  let sy = 0;
  const apply = () => {
    const vp = document.getElementById(vpId);
    if (vp) vp.setAttribute("transform", `translate(${pzState.tx.toFixed(1)},${pzState.ty.toFixed(1)}) scale(${pzState.scale.toFixed(3)})`);
  };
  svg.addEventListener("mousedown", (e) => {
    if (e.target.closest(".rt-node")) return;
    dragging = true;
    sx = e.clientX - pzState.tx;
    sy = e.clientY - pzState.ty;
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    pzState.tx = e.clientX - sx;
    pzState.ty = e.clientY - sy;
    apply();
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
  });
  document.getElementById(ziId)?.addEventListener("click", () => {
    pzState.scale = Math.min(2.0, pzState.scale * 1.18);
    apply();
  });
  document.getElementById(zoId)?.addEventListener("click", () => {
    pzState.scale = Math.max(0.28, pzState.scale * 0.85);
    apply();
  });
  document.getElementById(zrId)?.addEventListener("click", () => {
    if (onReset) onReset();
  });
}

function bindRegressionTreeControls() {
  document.getElementById("rt-root-select")?.addEventListener("change", (e) => {
    state.rtForcedRoot = e.target.value;
    state.rtSelectedNodeId = null;
    state.rtExpandedPaths.clear();
    loadRegressionTree();
  });
  document.getElementById("rt-depth-select")?.addEventListener("change", (e) => {
    state.rtMaxDepth = Number(e.target.value);
    state.rtSelectedNodeId = null;
    state.rtExpandedPaths.clear();
    loadRegressionTree();
  });
  document.getElementById("rt-minvar-select")?.addEventListener("change", (e) => {
    state.rtMinVarRed = Number(e.target.value);
    state.rtSelectedNodeId = null;
    state.rtExpandedPaths.clear();
    loadRegressionTree();
  });
  document.getElementById("rt-minleaf-select")?.addEventListener("change", (e) => {
    state.rtMinLeaf = Number(e.target.value);
    state.rtSelectedNodeId = null;
    state.rtExpandedPaths.clear();
    loadRegressionTree();
  });

  document.getElementById("sp-node-select")?.addEventListener("change", (e) => {
    state.rtSelectedNodeId = e.target.value;
    loadSplitProfile();
  });
  document.getElementById("sp-sort-select")?.addEventListener("change", (e) => {
    state.spSortBy = e.target.value;
    loadSplitProfile();
  });
  document.getElementById("sp-btn-to-cross")?.addEventListener("click", () => {
    openCrossTreeForNode(state.rtSelectedNodeId, null);
  });

  document.getElementById("ct-node-select")?.addEventListener("change", (e) => {
    state.rtSelectedNodeId = e.target.value;
    loadCrossTree();
  });
  document.getElementById("ct-target-cfg-select")?.addEventListener("change", (e) => {
    state.ctTargetCfgIdx = Number(e.target.value);
    loadCrossTree();
  });
  document.getElementById("ct-depth-select")?.addEventListener("change", (e) => {
    state.ctMaxDepth = Number(e.target.value);
    loadCrossTree();
  });

  bindTreePanZoom("rt-main-svg", "rt-main-vp", state.rtPz, "rt-btn-zi", "rt-btn-zo", "rt-btn-zr", () =>
    renderRegressionTree(true)
  );
  bindTreePanZoom("ct-main-svg", "ct-main-vp", state.ctPz, "ct-btn-zi", "ct-btn-zo", "ct-btn-zr", () =>
    renderCrossTree(true)
  );
}

function findRtNodeById(nd, id) {
  if (!nd) return null;
  if (nd.id === id) return nd;
  return findRtNodeById(nd.yes_child, id) || findRtNodeById(nd.no_child, id);
}

function findSlowestRtLeaf(nd) {
  if (!nd || nd.is_leaf) return nd;
  const a = findSlowestRtLeaf(nd.yes_child);
  const b = findSlowestRtLeaf(nd.no_child);
  if (!a) return b;
  if (!b) return a;
  return a.mean_tc >= b.mean_tc ? a : b;
}

function getLeafColorMeta(meanTc, globalMeanTc) {
  const diffDays = (meanTc - globalMeanTc) / 86400;
  if (diffDays >= 4) return { bg: "#fef2f2", border: "#dc2626", lbl: "Critica / Lenta" };
  if (diffDays <= -2.5) return { bg: "#f0fdf4", border: "#16a34a", lbl: "Veloce" };
  return { bg: "#fffbeb", border: "#d97706", lbl: "Media" };
}

// Shared SVG Decision Tree Renderer (used by both Vista 1 and Vista 3)
function renderDecisionTreeSvg(svgId, vpId, treeData, selectedNodeId, pzState, idPrefix, resetView, onSelectNode, onToggleExpand = null) {
  const svg = document.getElementById(svgId);
  const vp = document.getElementById(vpId);
  if (!svg || !vp || !treeData || !treeData.root) return;

  const root = treeData.root;
  const globalMean = treeData.global_mean_tc || root.mean_tc;
  const splitW = 224;
  const splitH = 112;
  const leafW = 192;
  const leafH = 88;
  const leafExpandH = 108;
  const gapX = 24;
  const gapY = 68;

  function measure(nd) {
    nd._w = nd.is_leaf ? leafW : splitW;
    nd._h = nd.is_leaf ? (nd.can_expand && onToggleExpand ? leafExpandH : leafH) : splitH;
    if (nd.is_leaf || !nd.yes_child || !nd.no_child) {
      nd._subW = nd._w;
    } else {
      measure(nd.yes_child);
      measure(nd.no_child);
      nd._subW = Math.max(nd._w, nd.yes_child._subW + nd.no_child._subW + gapX);
    }
  }
  measure(root);

  const coords = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;

  function place(nd, centerX, y) {
    nd._x = centerX - nd._w / 2;
    nd._y = y;
    coords.push(nd);
    minX = Math.min(minX, nd._x);
    maxX = Math.max(maxX, nd._x + nd._w);
    maxY = Math.max(maxY, nd._y + nd._h);
    if (!nd.is_leaf && nd.yes_child && nd.no_child) {
      const totalC = nd.yes_child._subW + nd.no_child._subW + gapX;
      const leftStart = centerX - totalC / 2;
      place(nd.yes_child, leftStart + nd.yes_child._subW / 2, y + nd._h + gapY);
      place(nd.no_child, leftStart + nd.yes_child._subW + gapX + nd.no_child._subW / 2, y + nd._h + gapY);
    }
  }
  place(root, 0, 26);

  let html = "";
  let extraDefs = "";

  // Edges (YES on left, NO on right)
  coords.forEach((nd) => {
    if (nd.is_leaf || !nd.yes_child || !nd.no_child) return;
    const bid = nd.split_behavior ? nd.split_behavior.id : "?";
    [
      { child: nd.yes_child, isYes: true, lbl: `SÌ · ${bid}` },
      { child: nd.no_child, isYes: false, lbl: `NO · ${bid}` },
    ].forEach((br) => {
      const c = br.child;
      const sx = nd._x + nd._w / 2;
      const sy = nd._y + nd._h;
      const tx = c._x + c._w / 2;
      const ty = c._y;
      const mx = (sx + tx) / 2;
      const my = (sy + ty) / 2;
      const delta = c.mean_tc - nd.mean_tc;
      const deltaStr = formatTCDeltaInRefUnit(delta, nd.mean_tc);
      const stroke = br.isYes ? "#2563eb" : "#64748b";
      const pillBg = br.isYes ? "#eff6ff" : "#f1f5f9";
      const pillCol = br.isYes ? "#1d4ed8" : "#334155";
      const dCol = delta > 1800 ? "#dc2626" : delta < -1800 ? "#16a34a" : "#475569";
      html += `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(sy + 30).toFixed(1)}, ${tx.toFixed(1)} ${(ty - 30).toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${br.isYes ? 2.2 : 1.7}" ${br.isYes ? "" : 'stroke-dasharray="5,3"'}/>`;
      html += `<rect x="${(mx - 54).toFixed(1)}" y="${(my - 11).toFixed(1)}" width="108" height="22" rx="11" fill="${pillBg}" stroke="${stroke}" stroke-width="1"/>`;
      html += `<text x="${mx.toFixed(1)}" y="${(my + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.3" font-weight="800" fill="${pillCol}">${escapeXml(br.lbl)} <tspan fill="${dCol}">(${escapeXml(deltaStr)})</tspan></text>`;
    });
  });

  // Nodes
  coords.forEach((nd) => {
    const isSel = nd.id === selectedNodeId;
    const diff = nd.mean_tc - globalMean;
    const diffStr = formatTCDeltaInRefUnit(diff, globalMean);

    if (nd.is_leaf) {
      const st = getLeafColorMeta(nd.mean_tc, globalMean);
      html += `<g class="rt-node" data-id="${escapeXml(nd.id)}">`;
      html += `<rect class="rt-bg" x="${nd._x.toFixed(1)}" y="${nd._y.toFixed(1)}" width="${nd._w}" height="${nd._h}" rx="10" fill="${st.bg}" stroke="${isSel ? "#0f172a" : st.border}" stroke-width="${isSel ? 3.2 : 1.8}"/>`;
      html += `<text x="${(nd._x + 10).toFixed(1)}" y="${(nd._y + 18).toFixed(1)}" font-size="9.8" font-weight="800" fill="${st.border}">FOGLIA · ${nd.n} PE (${nd.pct_of_root}%)</text>`;
      html += `<text x="${(nd._x + nd._w / 2).toFixed(1)}" y="${(nd._y + 44).toFixed(1)}" text-anchor="middle" font-size="16" font-weight="800" fill="#0f172a">${escapeXml(formatTC(nd.mean_tc))}</text>`;
      html += `<text x="${(nd._x + nd._w / 2).toFixed(1)}" y="${(nd._y + 60).toFixed(1)}" text-anchor="middle" font-size="10.2" font-weight="700" fill="${diff >= 0 ? "#dc2626" : "#16a34a"}">${escapeXml(diffStr)} vs media log</text>`;
      html += `<text x="${(nd._x + nd._w / 2).toFixed(1)}" y="${(nd._y + 74).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">std: ±${escapeXml(formatTC(nd.std_tc))}</text>`;
      if (nd.can_expand && onToggleExpand) {
        const expLbl = `+ Espandi (${nd.next_best_id} · −${nd.next_best_var_red}%)`;
        html += `<g class="rt-expand-btn" data-id="${escapeXml(nd.id)}" style="cursor:pointer;">
          <title>Espandi questo singolo ramo (split migliore: ${escapeXml(nd.next_best_id)}, −${nd.next_best_var_red}% varianza)</title>
          <rect x="${(nd._x + 12).toFixed(1)}" y="${(nd._y + 82).toFixed(1)}" width="${(nd._w - 24).toFixed(1)}" height="19" rx="9.5" fill="#ffffff" stroke="#2563eb" stroke-width="1.2"/>
          <text x="${(nd._x + nd._w / 2).toFixed(1)}" y="${(nd._y + 94.8).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="800" fill="#1d4ed8">${escapeXml(expLbl)}</text>
        </g>`;
      }
      html += `</g>`;
    } else {
      const sb = nd.split_behavior;
      const mini = buildMiniUmlInnerSvg(sb, `${idPrefix}${nd.id.replace(/[^a-zA-Z0-9]/g, "")}`, 4, 3);
      if (mini.defs) extraDefs += mini.defs;
      const availW = nd._w - 18;
      const availH = 50;
      const mScale = Math.min(1, availW / Math.max(1, mini.width), availH / Math.max(1, mini.height));
      const mOx = nd._x + 9 + (availW - mini.width * mScale) / 2;
      const mOy = nd._y + 26 + (availH - mini.height * mScale) / 2;

      html += `<g class="rt-node" data-id="${escapeXml(nd.id)}">`;
      html += `<rect class="rt-bg" x="${nd._x.toFixed(1)}" y="${nd._y.toFixed(1)}" width="${nd._w}" height="${nd._h}" rx="11" fill="#ffffff" stroke="${isSel ? "#0f172a" : "#2563eb"}" stroke-width="${isSel ? 3.2 : 1.8}"/>`;
      html += `<text x="${(nd._x + 10).toFixed(1)}" y="${(nd._y + 18).toFixed(1)}" font-size="11.5" font-weight="800" fill="#0f172a">Split: ${escapeXml(sb.id)}</text>`;
      html += `<rect x="${(nd._x + nd._w - 88).toFixed(1)}" y="${(nd._y + 6).toFixed(1)}" width="78" height="16" rx="8" fill="#dbeafe"/>`;
      html += `<text x="${(nd._x + nd._w - 49).toFixed(1)}" y="${(nd._y + 17).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="800" fill="#1d4ed8">−${nd.var_red_pct}% var</text>`;
      html += `<g transform="translate(${mOx.toFixed(1)},${mOy.toFixed(1)}) scale(${mScale.toFixed(3)})">${mini.inner}</g>`;
      html += `<text x="${(nd._x + 10).toFixed(1)}" y="${(nd._y + nd._h - 9).toFixed(1)}" font-size="10" font-weight="700" fill="#475569">${nd.n} PE (${nd.pct_of_root}%)</text>`;
      if (nd.is_manually_expanded && onToggleExpand) {
        html += `<g class="rt-collapse-btn" data-id="${escapeXml(nd.id)}" style="cursor:pointer;">
          <title>Comprimi questo ramo espanso manualmente</title>
          <rect x="${(nd._x + nd._w / 2 - 28).toFixed(1)}" y="${(nd._y + nd._h - 21).toFixed(1)}" width="56" height="16" rx="8" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>
          <text x="${(nd._x + nd._w / 2).toFixed(1)}" y="${(nd._y + nd._h - 10).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#334155">− Chiudi</text>
        </g>`;
      }
      html += `<text x="${(nd._x + nd._w - 10).toFixed(1)}" y="${(nd._y + nd._h - 9).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="800" fill="#0f172a">TC: ${escapeXml(formatTC(nd.mean_tc))}</text>`;
      html += `</g>`;
    }
  });

  const nodeById = new Map(coords.map((nd) => [nd.id, nd]));
  vp.innerHTML = (extraDefs ? `<defs>${extraDefs}</defs>` : "") + html;
  vp.querySelectorAll(".rt-expand-btn").forEach((btn) => {
    btn.addEventListener("mousedown", (ev) => ev.stopPropagation());
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      hideBehUmlHoverCard();
      if (onToggleExpand) onToggleExpand(btn.dataset.id, true);
    });
  });
  vp.querySelectorAll(".rt-collapse-btn").forEach((btn) => {
    btn.addEventListener("mousedown", (ev) => ev.stopPropagation());
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      hideBehUmlHoverCard();
      if (onToggleExpand) onToggleExpand(btn.dataset.id, false);
    });
  });
  vp.querySelectorAll(".rt-node").forEach((g) => {
    const nd = nodeById.get(g.dataset.id);
    if (nd && !nd.is_leaf && nd.split_behavior && nd.split_behavior.dag) {
      g.addEventListener("mouseenter", () => {
        showBehUmlHoverCard(
          {
            id: `${nd.split_behavior.id} (γ #${treeData.cfg_idx})`,
            dag: nd.split_behavior.dag,
          },
          g,
          "auto"
        );
      });
      g.addEventListener("mouseleave", () => {
        hideBehUmlHoverCard();
      });
    }
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      hideBehUmlHoverCard();
      if (onSelectNode) onSelectNode(g.dataset.id);
    });
  });

  const doFit = () => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const bw = maxX - minX + 64;
    const bh = maxY + 42;
    pzState.scale = Math.max(0.3, Math.min(1.02, (rect.width - 36) / Math.max(300, bw), (rect.height - 28) / Math.max(200, bh)));
    pzState.tx = rect.width / 2 - ((minX + maxX) / 2) * pzState.scale;
    pzState.ty = Math.max(12, (rect.height - bh * pzState.scale) / 2);
    vp.setAttribute("transform", `translate(${pzState.tx.toFixed(1)},${pzState.ty.toFixed(1)}) scale(${pzState.scale.toFixed(3)})`);
  };

  if (resetView) {
    const rect = svg.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) doFit();
    else requestAnimationFrame(doFit);
  } else {
    vp.setAttribute("transform", `translate(${pzState.tx.toFixed(1)},${pzState.ty.toFixed(1)}) scale(${pzState.scale.toFixed(3)})`);
  }
}

function populateRtRootSelect() {
  const sel = document.getElementById("rt-root-select");
  if (!sel) return;
  const behs = [...(state.behDistData?.behaviors || [])].sort((a, b) => a.behavior_idx - b.behavior_idx);
  sel.innerHTML =
    `<option value="auto">✨ Automatica (miglior split TC)</option>` +
    behs.map((b) => `<option value="${b.behavior_idx}">Forza: ${escapeXml(b.id)} (${b.S} PE · ${formatTC(b.TC)})</option>`).join("");
  sel.value = String(state.rtForcedRoot || "auto");
}

function populateSplitNodeSelectors() {
  const nodes = state.rtData?.nodes_flat || [];
  const opts = nodes
    .map((n) => {
      const tag = n.is_leaf ? "Foglia" : `Split ${n.split_id}`;
      return `<option value="${escapeXml(n.id)}">[${tag}] ${escapeXml(n.rule_text)} · ${n.n} PE (${formatTC(n.mean_tc)})</option>`;
    })
    .join("");
  ["sp-node-select", "ct-node-select"].forEach((sid) => {
    const el = document.getElementById(sid);
    if (!el) return;
    el.innerHTML = opts;
    if (state.rtSelectedNodeId) el.value = state.rtSelectedNodeId;
  });
}

async function loadRegressionTree() {
  populateRtRootSelect();
  const res = await fetch("/api/regression-tree", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cfg_idx: state.cfgIdx,
      max_depth: state.rtMaxDepth,
      min_leaf: state.rtMinLeaf,
      min_var_red_pct: state.rtMinVarRed,
      expanded_paths: [...state.rtExpandedPaths],
      forced_root_idx: state.rtForcedRoot === "auto" ? null : Number(state.rtForcedRoot),
    }),
  });
  const data = await res.json();
  if (data.status !== "ok") return;
  state.rtData = data;
  if (!state.rtSelectedNodeId || !findRtNodeById(data.root, state.rtSelectedNodeId)) {
    const slowLeaf = findSlowestRtLeaf(data.root);
    state.rtSelectedNodeId = slowLeaf ? slowLeaf.id : data.root.id;
  }
  populateSplitNodeSelectors();
  renderRegressionTree(true);
}

function renderRegressionTree(resetView = false) {
  const data = state.rtData;
  if (!data) return;
  const r2El = document.getElementById("rt-r2-badge");
  if (r2El) r2El.textContent = `Varianza TC spiegata (R²): ${data.r2_pct}%`;

  renderDecisionTreeSvg(
    "rt-main-svg",
    "rt-main-vp",
    data,
    state.rtSelectedNodeId,
    state.rtPz,
    "rtm",
    resetView,
    (nodeId) => {
      state.rtSelectedNodeId = nodeId;
      populateSplitNodeSelectors();
      renderRegressionTree(false);
    },
    (nodeId, expand) => {
      if (expand) {
        state.rtExpandedPaths.add(nodeId);
      } else {
        [...state.rtExpandedPaths].forEach((p) => {
          if (p === nodeId || p.startsWith(nodeId + ".")) state.rtExpandedPaths.delete(p);
        });
      }
      loadRegressionTree();
    }
  );
  renderRtSelectedBar();
}

function renderRtSelectedBar() {
  const bar = document.getElementById("rt-selected-bar");
  const data = state.rtData;
  if (!bar || !data) return;
  const nd = findRtNodeById(data.root, state.rtSelectedNodeId) || data.root;
  const rulesHtml = nd.rules.length
    ? nd.rules
        .map((r) => `<span class="rt-rule-chip ${r.present ? "yes" : "no"}">${escapeXml(r.id)} = ${r.present ? "SÌ" : "NO"}</span>`)
        .join(` <span class="muted-text" style="font-weight:700;">∧</span> `)
    : `<span class="rt-rule-chip yes">Log completo</span>`;
  const diffStr = formatTCDeltaInRefUnit(nd.delta_vs_log, data.global_mean_tc);
  const diffCls = nd.delta_vs_log > 0 ? "neg-imp" : nd.delta_vs_log < 0 ? "pos-imp" : "";

  bar.innerHTML = `
    <div class="rt-sel-left">
      <strong style="font-size:12.5px;">${nd.is_leaf ? "Foglia selezionata:" : `Nodo split (${escapeXml(nd.split_behavior?.id || "")}):`}</strong>
      ${rulesHtml}
      <span class="rt-sel-kpis">· <strong>${nd.n} PE</strong> (${nd.pct_of_log}%) · TC: <strong>${escapeXml(formatTC(nd.mean_tc))}</strong> (<span class="${diffCls}">${escapeXml(diffStr)}</span>)</span>
    </div>
    <div class="rt-sel-actions">
      ${!nd.is_leaf && nd.split_behavior ? `<button type="button" class="btn btn-xs" id="rt-btn-detail-split">Dettaglio ${escapeXml(nd.split_behavior.id)}</button>` : ""}
      <button type="button" class="btn btn-xs btn-primary" id="rt-btn-go-profile">Perché succede? (Customer / Prodotti) →</button>
      <button type="button" class="btn btn-xs btn-accent" id="rt-btn-go-cross">Proietta ${nd.n} PE su altra Config (γ') →</button>
    </div>
  `;

  document.getElementById("rt-btn-detail-split")?.addEventListener("click", () => {
    if (nd.split_behavior) openBehaviorPopup(nd.split_behavior.behavior_idx, true);
  });
  document.getElementById("rt-btn-go-profile")?.addEventListener("click", () => {
    openSplitProfileForNode(nd.id);
  });
  document.getElementById("rt-btn-go-cross")?.addEventListener("click", () => {
    openCrossTreeForNode(nd.id, null);
  });
}

function openSplitProfileForNode(nodeId) {
  if (nodeId) state.rtSelectedNodeId = nodeId;
  switchDashboardView("tab-split-profile", true);
}

function openCrossTreeForNode(nodeId, suggestedCfgIdx = null) {
  if (nodeId) state.rtSelectedNodeId = nodeId;
  if (suggestedCfgIdx !== null && suggestedCfgIdx !== undefined) {
    state.ctTargetCfgIdx = Number(suggestedCfgIdx);
  }
  switchDashboardView("tab-cross-tree", true);
}

async function loadSplitProfile() {
  if (!state.rtData) {
    await loadRegressionTree();
  }
  if (!state.rtData) return;
  populateSplitNodeSelectors();
  const nd = findRtNodeById(state.rtData.root, state.rtSelectedNodeId) || state.rtData.root;
  const res = await fetch("/api/split-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pe_idxs: nd.pe_idxs || [],
      sort_by: state.spSortBy || "lift",
    }),
  });
  const data = await res.json();
  if (data.status !== "ok") return;
  state.spData = { profile: data, node: nd };
  renderSplitProfile();
}

function renderSplitProfile() {
  const strip = document.getElementById("sp-summary-strip");
  const grid = document.getElementById("sp-cards-grid");
  if (!strip || !grid || !state.spData) return;
  const { profile, node } = state.spData;
  const rulesHtml = node.rules.length
    ? node.rules
        .map((r) => `<span class="rt-rule-chip ${r.present ? "yes" : "no"}">${escapeXml(r.id)} = ${r.present ? "SÌ" : "NO"}</span>`)
        .join(` <span class="muted-text">∧</span> `)
    : `<span class="rt-rule-chip yes">Log completo</span>`;
  const diffStr = formatTCDeltaInRefUnit(profile.delta_vs_log, profile.global_mean_tc);
  const diffCls = profile.delta_vs_log > 0 ? "neg-imp" : profile.delta_vs_log < 0 ? "pos-imp" : "";

  strip.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
      <strong>Split attivo (γ #${state.cfgIdx}):</strong> ${rulesHtml}
    </div>
    <div class="sp-kpi-pills">
      <span class="sp-kpi-pill">PE nello split: <strong>${profile.n_split}</strong> (${profile.pct_of_log}%)</span>
      <span class="sp-kpi-pill">TC medio split: <strong>${escapeXml(formatTC(profile.split_mean_tc))}</strong></span>
      <span class="sp-kpi-pill">Δ vs media log: <strong class="${diffCls}">${escapeXml(diffStr)}</strong></span>
    </div>
  `;

  const attrs = profile.attributes || [];
  if (!attrs.length) {
    grid.innerHTML = `<div class="dash-placeholder-body">Nessun attributo categorico di oggetto trovato nel dataset.</div>`;
    return;
  }

  grid.innerHTML = attrs
    .map((a) => {
      const pal = getObjectColor(a.object_type);
      const rowsHtml = a.values
        .slice(0, 12)
        .map((r) => {
          const lCls = r.lift >= 1.5 ? "sp-lift-high" : r.lift >= 1.15 ? "sp-lift-med" : "sp-lift-norm";
          return `
            <div class="sp-val-row">
              <div class="sp-val-top">
                <span class="sp-val-name" title="${escapeXml(r.value)}">${escapeXml(r.value)}</span>
                <span class="sp-lift-badge ${lCls}" title="Rapporto tra % nello split e % nel log">Lift ${r.lift.toFixed(2)}×</span>
              </div>
              <div class="sp-bar-track">
                <div class="sp-bar-fill" style="width:${Math.min(100, r.pct_split).toFixed(1)}%;"></div>
                <div class="sp-bar-log-mark" style="left:${Math.min(99, r.pct_log).toFixed(1)}%;" title="Media log: ${r.pct_log}%"></div>
              </div>
              <div class="sp-val-meta">
                <span>Split: <strong>${r.count_split} PE (${r.pct_split}%)</strong> · Log: ${r.pct_log}%</span>
                <span>TC: <strong>${escapeXml(formatTC(r.mean_tc_split))}</strong></span>
              </div>
            </div>`;
        })
        .join("");

      const bridgeBtn = a.suggested_cfg
        ? `<button type="button" class="btn btn-xs btn-primary sp-bridge-cfg-btn" data-cfg="${a.suggested_cfg.cfg_idx}" title="Apri l'Albero Cross-Configurazione su queste ${profile.n_split} PE usando γ #${a.suggested_cfg.cfg_idx}">Esplora su γ #${a.suggested_cfg.cfg_idx} (${a.attr_name}) →</button>`
        : `<span class="muted-text">Attributo informativo</span>`;

      return `
        <div class="sp-attr-card">
          <div class="sp-attr-head">
            <div class="sp-attr-title">
              <span class="obj-color-chip obj-color-chip-sm" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};">
                <span class="obj-color-dot" style="background:${pal.border};"></span>${escapeXml(a.object_type)}
              </span>
              <span>${escapeXml(a.attr_name)}</span>
            </div>
            <span class="sp-lift-badge ${a.max_lift >= 1.5 ? "sp-lift-high" : "sp-lift-norm"}">Max Lift ${a.max_lift.toFixed(2)}×</span>
          </div>
          <div class="sp-attr-body">${rowsHtml}</div>
          <div class="sp-attr-foot">
            <span>${a.distinct_count} valori nello split</span>
            ${bridgeBtn}
          </div>
        </div>`;
    })
    .join("");

  grid.querySelectorAll(".sp-bridge-cfg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      openCrossTreeForNode(node.id, Number(btn.dataset.cfg));
    });
  });
}

function populateCrossTargetCfgSelect() {
  const sel = document.getElementById("ct-target-cfg-select");
  if (!sel || !state.meta) return;
  const cfgs = (state.meta.configurations || []).filter((c) => c.cfg_idx !== state.cfgIdx && c.n_behaviors > 0);
  const types = state.meta.types || [];
  const lvNames = state.meta.level_names || {};

  if (!cfgs.length) {
    sel.innerHTML = `<option value="${state.cfgIdx}">Nessun'altra configurazione disponibile</option>`;
    return;
  }
  if (state.ctTargetCfgIdx === null || !cfgs.some((c) => c.cfg_idx === state.ctTargetCfgIdx)) {
    state.ctTargetCfgIdx = cfgs[0].cfg_idx;
  }
  sel.innerHTML = cfgs
    .map((c) => {
      const desc = types.map((t, i) => `${t}:${(lvNames[t] && lvNames[t][c.cfg[i]]) || c.cfg[i]}`).join(" · ");
      return `<option value="${c.cfg_idx}" ${c.cfg_idx === state.ctTargetCfgIdx ? "selected" : ""}>γ #${c.cfg_idx} (${c.cfg.join(",")}) · ${c.n_behaviors} beh — ${escapeXml(desc)}</option>`;
    })
    .join("");
}

async function loadCrossTree() {
  if (!state.rtData) {
    await loadRegressionTree();
  }
  if (!state.rtData) return;
  populateSplitNodeSelectors();
  populateCrossTargetCfgSelect();

  const nd = findRtNodeById(state.rtData.root, state.rtSelectedNodeId) || state.rtData.root;
  const targetCfg = state.ctTargetCfgIdx !== null ? state.ctTargetCfgIdx : state.cfgIdx;
  const minLeaf = Math.max(5, Math.floor((nd.n || 40) * 0.12));

  const res = await fetch("/api/regression-tree", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cfg_idx: targetCfg,
      max_depth: state.ctMaxDepth || 2,
      min_leaf: minLeaf,
      min_var_red_pct: 3.0,
      expanded_paths: [...state.ctExpandedPaths],
      pe_idxs: nd.pe_idxs || [],
    }),
  });
  const data = await res.json();
  if (data.status !== "ok") return;
  state.ctData = { tree: data, sourceNode: nd };
  state.ctSelectedNodeId = data.root.id;
  renderCrossTree(true);
}

function renderCrossTree(resetView = false) {
  if (!state.ctData) return;
  const { tree, sourceNode } = state.ctData;
  const r2El = document.getElementById("ct-r2-badge");
  const strip = document.getElementById("ct-context-strip");
  const emptyEl = document.getElementById("ct-empty-msg");
  const svgEl = document.getElementById("ct-main-svg");

  if (r2El) r2El.textContent = `R² locale su γ #${tree.cfg_idx}: ${tree.r2_pct}%`;

  const rulesHtml = sourceNode.rules.length
    ? sourceNode.rules
        .map((r) => `<span class="rt-rule-chip ${r.present ? "yes" : "no"}">${escapeXml(r.id)} = ${r.present ? "SÌ" : "NO"}</span>`)
        .join(` <span class="muted-text">∧</span> `)
    : `<span class="rt-rule-chip yes">Log completo</span>`;

  const targetLevelsHtml = (tree.cfg_levels || [])
    .map((lv) => {
      const pal = getObjectColor(lv.type);
      return `<span class="obj-color-chip obj-color-chip-sm" style="background:${pal.bg};color:${pal.text};border-color:${pal.border};"><span class="obj-color-dot" style="background:${pal.border};"></span><strong>${escapeXml(lv.type)}</strong>: ${escapeXml(lv.level)}</span>`;
    })
    .join("");

  if (strip) {
    strip.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <strong>Partenza (γ #${state.cfgIdx}):</strong> ${rulesHtml}
        <span class="muted-text">→ <strong>${sourceNode.n} PE</strong> (TC ${escapeXml(formatTC(sourceNode.mean_tc))})</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:12px;">Proiettate su γ #${tree.cfg_idx}:</strong> ${targetLevelsHtml}
      </div>
    `;
  }

  if (tree.root.is_leaf) {
    if (svgEl) svgEl.style.display = "none";
    if (emptyEl) {
      emptyEl.textContent = `Nessuno split significativo in γ #${tree.cfg_idx}: i behavior di questa configurazione non dividono ulteriormente le ${sourceNode.n} PE selezionate (min ${tree.min_leaf} PE/foglia). Prova un'altra configurazione γ' oppure seleziona un nodo più ampio.`;
      emptyEl.classList.remove("hidden");
    }
    return;
  }

  emptyEl?.classList.add("hidden");
  if (svgEl) svgEl.style.display = "block";

  renderDecisionTreeSvg(
    "ct-main-svg",
    "ct-main-vp",
    tree,
    state.ctSelectedNodeId,
    state.ctPz,
    "ctm",
    resetView,
    (nodeId) => {
      state.ctSelectedNodeId = nodeId;
      renderCrossTree(false);
    },
    (nodeId, expand) => {
      if (expand) {
        state.ctExpandedPaths.add(nodeId);
      } else {
        [...state.ctExpandedPaths].forEach((p) => {
          if (p === nodeId || p.startsWith(nodeId + ".")) state.ctExpandedPaths.delete(p);
        });
      }
      loadCrossTree();
    }
  );
  renderCtSelectedBar();
}

function renderCtSelectedBar() {
  const bar = document.getElementById("ct-selected-bar");
  if (!bar || !state.ctData) return;
  const { tree, sourceNode } = state.ctData;
  const nd = findRtNodeById(tree.root, state.ctSelectedNodeId) || tree.root;
  const rulesHtml = nd.rules.length
    ? nd.rules
        .map((r) => `<span class="rt-rule-chip ${r.present ? "yes" : "no"}">${escapeXml(r.id)} = ${r.present ? "SÌ" : "NO"}</span>`)
        .join(` <span class="muted-text" style="font-weight:700;">∧</span> `)
    : `<span class="rt-rule-chip yes">Radice proiezione (γ #${tree.cfg_idx})</span>`;
  const diffStr = formatTCDeltaInRefUnit(nd.delta_vs_log, tree.global_mean_tc);
  const diffCls = nd.delta_vs_log > 0 ? "neg-imp" : nd.delta_vs_log < 0 ? "pos-imp" : "";

  const srcLastRule = sourceNode.rules && sourceNode.rules.length ? sourceNode.rules[sourceNode.rules.length - 1] : null;
  const canCompareCross = Boolean(!nd.is_leaf && nd.split_behavior && srcLastRule);

  bar.innerHTML = `
    <div class="rt-sel-left">
      <strong style="font-size:12.5px;">${nd.is_leaf ? `Foglia in γ #${tree.cfg_idx}:` : `Split in γ #${tree.cfg_idx} (${escapeXml(nd.split_behavior?.id || "")}):`}</strong>
      ${rulesHtml}
      <span class="rt-sel-kpis">· <strong>${nd.n} PE</strong> (${nd.pct_of_root}% dello split) · TC: <strong>${escapeXml(formatTC(nd.mean_tc))}</strong> (<span class="${diffCls}">${escapeXml(diffStr)} vs log</span>)</span>
    </div>
    <div class="rt-sel-actions">
      ${!nd.is_leaf && nd.split_behavior ? `<button type="button" class="btn btn-xs btn-primary" id="ct-btn-detail-split">Dettaglio ${escapeXml(nd.split_behavior.id)} (in γ #${tree.cfg_idx})</button>` : ""}
      ${canCompareCross ? `<button type="button" class="btn btn-xs btn-accent" id="ct-btn-compare-cross">Confronta ${escapeXml(srcLastRule.id)} (γ #${state.cfgIdx}) vs ${escapeXml(nd.split_behavior.id)} (γ #${tree.cfg_idx})</button>` : ""}
    </div>
  `;

  document.getElementById("ct-btn-detail-split")?.addEventListener("click", () => {
    if (nd.split_behavior) {
      openBehaviorPopup(nd.split_behavior.behavior_idx, false, tree.cfg_idx);
    }
  });
  document.getElementById("ct-btn-compare-cross")?.addEventListener("click", () => {
    if (canCompareCross) {
      runBehaviorComparison([srcLastRule.behavior_idx, nd.split_behavior.behavior_idx], tree.cfg_idx);
    }
  });
}

document.addEventListener("DOMContentLoaded", initApp);
