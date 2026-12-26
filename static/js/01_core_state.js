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

