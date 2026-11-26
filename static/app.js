/* ==========================================================================
   OCPM Behavior Analytics — Clean Controller with Always-On window.history
   - Page 1: ONLY Situation Table + Behavior Distribution Chart
   - Page 2: Behaviors List (accessible by clicking on zones / button, with
             browser Back button returning to Page 1)
   - Pop-up Modal: Explicit Behavior Direct Graph + KPIs (opened whenever a
             Behavior B1..BN is clicked in Situation Table, Behaviors List,
             or Regression Tree; also integrated with window.history!)
   - Page 3: Regression Tree Causal Analysis on TC
   - Page 4: Multi-level Abstraction Explorer (gamma)
   ========================================================================== */

if (window.cytoscape && window.cytoscapeDagre) {
  window.cytoscape.use(window.cytoscapeDagre);
}

const state = {
  meta: null,
  cfgIdx: 0,
  unitFmt: "pretty", // 'pretty' | 'raw'
  activeTab: "tab-page1",
  popupBehaviorIdx: null, // null when closed, integer behavior_idx when open

  // Behavior-centric distribution filter
  behThresholdPct: 20.0,
  activeBehZones: ["low", "mid", "high"],
  behDistData: null,

  // Behaviors table state
  behSearch: "",
  behSortBy: "S",
  behSortDir: "desc",
  selectedBehaviorIdx: 0,
  checkedBehaviorIndices: new Set(),

  // Situation table state
  peSearch: "",
  peSortBy: "pe_idx",
  peSortDir: "asc",
  peOffset: 0,
  peLimit: 50,

  // Visual analysis state (Focal Ego-Network + 4-Quadrant Bubble Chart)
  minJaccard: 0.25,
  focalBehaviorIdx: null,
  focalTopN: 5,
  showIsolatedNodes: false,
  visZonesFilter: ["low", "mid", "high"],
  visualData: null,

  // Instances
  behDistChart: null,
  pieChart: null,
  inspCy: null,
  netCy: null,
  quadrantChart: null,
  compareCyList: [],
  _isRestoringHistory: false,
};

const OBJECT_PALETTE = [
  { bg: "#dbeafe", border: "#2563eb", text: "#1e3a8a" }, // Blue
  { bg: "#ffedd5", border: "#ea580c", text: "#7c2d12" }, // Orange
  { bg: "#dcfce7", border: "#16a34a", text: "#14532d" }, // Green
  { bg: "#f3e8ff", border: "#9333ea", text: "#581c87" }, // Purple
  { bg: "#ffe4e6", border: "#e11d48", text: "#881337" }, // Rose / Red
  { bg: "#ccfbf1", border: "#0d9488", text: "#134e4a" }, // Teal
  { bg: "#fef9c3", border: "#ca8a04", text: "#713f12" }, // Gold
  { bg: "#e0e7ff", border: "#4f46e5", text: "#312e81" }, // Indigo
  { bg: "#fae8ff", border: "#c026d3", text: "#701a75" }, // Fuchsia
  { bg: "#cffafe", border: "#0891b2", text: "#164e63" }, // Cyan
];

const _objColorCache = new Map();

function getObjectColor(objType) {
  const key = String(objType || "").trim();
  if (!key) return OBJECT_PALETTE[0];
  if (_objColorCache.has(key)) return _objColorCache.get(key);

  const types = (state.meta && state.meta.types) || [];
  let idx = types.indexOf(key);
  if (idx < 0) {
    // Assign next unused palette slot deterministically so different objects always get distinct colors!
    idx = _objColorCache.size;
  }
  const color = OBJECT_PALETTE[idx % OBJECT_PALETTE.length];
  _objColorCache.set(key, color);
  return color;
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

// ============================================================================
// ALWAYS-ON BROWSER HISTORY MANAGER (pushState / popstate)
// ============================================================================
function buildHistorySnapshot() {
  return {
    tab: state.activeTab,
    cfgIdx: state.cfgIdx,
    zones: [...state.activeBehZones],
    popupBeh: state.popupBehaviorIdx,
  };
}

function buildUrlHash(snap) {
  const parts = [`tab=${snap.tab}`, `cfg=${snap.cfgIdx}`, `zones=${snap.zones.join(",")}`];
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
      const selCfg = document.getElementById("select-cfg");
      if (selCfg) selCfg.value = state.cfgIdx;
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

    if (snap.tab && snap.tab !== state.activeTab) {
      switchTab(snap.tab, false);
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
// INITIALIZATION
// ============================================================================
async function initApp() {
  bindEvents();
  await loadMetadata();
  await refreshAll(false);

  // Set initial history state so Back button always has a baseline
  const initSnap = buildHistorySnapshot();
  window.history.replaceState(initSnap, "", buildUrlHash(initSnap));

  window.addEventListener("popstate", (e) => {
    if (e.state) {
      restoreFromHistoryState(e.state);
    } else {
      closeBehaviorPopup(false);
      switchTab("tab-page1", false);
    }
  });
}

async function loadMetadata() {
  const res = await fetch("/api/meta");
  const data = await res.json();
  state.meta = data;

  document.getElementById("dataset-badge").textContent =
    `${data.pkl_file || "Bundle"} — ${data.n_executions} Process Executions | ${data.n_events} Eventi | Oggetto Guida: ${data.leading_type}`;

  document.getElementById("input-folder-path").value = data.data_dir || "";

  const selCfg = document.getElementById("select-cfg");
  selCfg.innerHTML = "";
  let firstValid = 0;
  data.configurations.forEach((c, idx) => {
    if (c.n_behaviors > 0 && data.configurations[firstValid].n_behaviors === 0) {
      firstValid = idx;
    }
    const opt = document.createElement("option");
    opt.value = c.cfg_idx;
    opt.textContent = `[γ #${c.cfg_idx}] (${c.cfg.join(",")}) ${c.label} — ${c.n_behaviors} Behaviors`;
    selCfg.appendChild(opt);
  });
  state.cfgIdx = firstValid;
  selCfg.value = state.cfgIdx;

  renderAbstractionsTab();
}

async function refreshAll(recordHistory = false) {
  await Promise.all([
    loadBehaviorDistributionAndList(),
    loadSituationTable(),
  ]);
  if (state.activeTab === "tab-visual") {
    await loadVisualBehaviorAnalysis();
  }
  if (state.popupBehaviorIdx !== null) {
    await openBehaviorPopup(state.popupBehaviorIdx, false);
  }
  renderAbstractionsTab();
  if (recordHistory) pushAppHistory();
}

// ============================================================================
// PAGE 1: BEHAVIOR-CENTRIC DISTRIBUTION CHART & 3 COHORT CARDS
// ============================================================================
async function loadBehaviorDistributionAndList() {
  const url = `/api/behavior-distribution?cfg_idx=${state.cfgIdx}&threshold_pct=${state.behThresholdPct}`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.status !== "ok") return;

  state.behDistData = data;

  const half = (data.threshold_pct / 2).toFixed(0);
  const mid = (100 - data.threshold_pct).toFixed(0);
  document.getElementById("beh-tail-hint").textContent =
    `(${half}% Behaviors Veloci | ${mid}% Behaviors Medi | ${half}% Behaviors Lenti — TC medio log: ${formatTC(data.global_pe_tc_mean)})`;

  ["low", "mid", "high"].forEach((zk) => {
    const z = data.zones[zk] || { count: 0, pct: 0, avg_tc: 0, avg_support: 0 };
    document.getElementById(`bzc-${zk}-count`).textContent = `${z.count} Behaviors (${z.pct}%)`;
    document.getElementById(`bzc-${zk}-tc`).textContent = formatTC(z.avg_tc);
    document.getElementById(`bzc-${zk}-s`).textContent = `${z.avg_support} PE`;
  });

  renderBehaviorDistributionChart(data);
  renderBehaviorsTable();
}

function renderBehaviorDistributionChart(data) {
  const ctx = document.getElementById("beh-distribution-chart").getContext("2d");
  const bins = data.bins || [];

  const labels = bins.map((b) => formatTC(b.center));
  const counts = bins.map((b) => b.behavior_count);
  const gauss = bins.map((b) => b.gaussian);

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
      if (bins.length < 3) return;
      const { ctx: c, chartArea, scales } = chart;
      const xAxis = scales.x;
      if (!xAxis) return;

      function getX(val) {
        for (let i = 0; i < bins.length; i++) {
          if (val >= bins[i].start && val <= bins[i].end) return xAxis.getPixelForValue(i);
        }
        return null;
      }

      const lines = [
        { val: data.low_cut, color: "#16a34a", lbl: "Veloci" },
        { val: data.mean, color: "#0f172a", lbl: "TC Medio" },
        { val: data.high_cut, color: "#dc2626", lbl: "Lenti" },
      ];
      lines.forEach((ln) => {
        const x = getX(ln.val);
        if (x === null) return;
        c.save();
        c.beginPath();
        c.setLineDash([5, 4]);
        c.lineWidth = 1.7;
        c.strokeStyle = ln.color;
        c.moveTo(x, chartArea.top);
        c.lineTo(x, chartArea.bottom);
        c.stroke();
        c.fillStyle = ln.color;
        c.font = "bold 10px Inter, sans-serif";
        c.textAlign = "center";
        c.fillText(ln.lbl, x, chartArea.top + 10);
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
          type: "line",
          label: "Curva di Densità Behaviors",
          data: gauss,
          borderColor: "#0f172a",
          borderWidth: 2,
          pointRadius: 0,
          tension: 0.4,
          order: 1,
        },
        {
          type: "bar",
          label: "N° Behaviors (clicca per vedere la lista)",
          data: counts,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1,
          barPercentage: 0.96,
          categoryPercentage: 0.95,
          order: 2,
        },
      ],
    },
    plugins: [cutLinesPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (_e, els) => {
        if (!els || !els.length) return;
        const b = bins[els[0].index];
        if (b && b.zone) {
          // Clicking a bar filters to that zone and navigates to Lista Behaviors (with Back button support!)
          state.activeBehZones = [b.zone];
          ["low", "mid", "high"].forEach((zk) => {
            document.getElementById(`bcard-${zk}`)?.classList.toggle("active", state.activeBehZones.includes(zk));
          });
          renderBehaviorDistributionChart(state.behDistData);
          renderBehaviorsTable();
          switchTab("tab-behaviors", true);
        }
      },
      plugins: {
        legend: { position: "top", labels: { boxWidth: 12, font: { size: 11 } } },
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
          title: { display: true, text: "Tempo di Completamento Medio del Behavior (TC)", font: { size: 11, weight: "bold" } },
          ticks: { maxTicksLimit: 8, font: { size: 10 } },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: "N° Behaviors", font: { size: 11, weight: "bold" } },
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

// ============================================================================
// PAGE 1 (LEFT): SITUATION TABLE (Click B1..BN opens Behavior Pop-up Modal!)
// ============================================================================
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
  const activeColIdx = state.selectedBehaviorIdx;

  let hHtml = `<tr><th class="sticky-col-left">Process Execution (PE)</th>`;
  headers.forEach((bh) => {
    hHtml += `<th class="sit-beh-th" data-bidx="${bh.behavior_idx}" style="cursor:pointer;" title="Clicca per aprire il Pop-up del Grafo di ${bh.id} (Supporto=${bh.support_global} PE)">
      <span style="text-decoration:underline;color:#1d4ed8;">${bh.id}</span> 🔍
    </th>`;
  });
  hHtml += `<th style="background:#fef3c7;">TC (Tempo Completamento)</th><th style="background:#e0e7ff;">S (N° Behaviors)</th></tr>`;
  thead.innerHTML = hHtml;

  // Clicking on any B1..BN column header opens the Behavior Pop-up Modal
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
          <td style="font-weight:700;text-align:right;">${formatTC(r.TC)}</td>
          <td style="font-weight:700;">${r.S}</td>
        </tr>`;
      })
      .join("");

    // Also allow clicking any 'Y' cell in the Situation Table to open that Behavior's Pop-up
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
// PAGE 2: BEHAVIORS LIST TABLE
// ============================================================================
function renderBehaviorsTable() {
  const tbody = document.getElementById("behaviors-tbody");
  if (!state.behDistData || !tbody) return;

  // Render active zone filter pills inside Page 2 toolbar so user can also toggle them from Page 2
  const pillsBar = document.getElementById("active-zones-pills-bar");
  if (pillsBar) {
    const zMeta = {
      low: { lbl: "🟢 Veloci", cls: "low" },
      mid: { lbl: "🟡 Medi", cls: "mid" },
      high: { lbl: "🔴 Lenti", cls: "high" },
    };
    pillsBar.innerHTML = ["low", "mid", "high"]
      .map((zk) => {
        const on = state.activeBehZones.includes(zk);
        return `<button type="button" class="band-val ${zMeta[zk].cls} p2-zone-toggle" data-zone="${zk}" style="cursor:pointer;border:1px solid currentColor;opacity:${on ? 1 : 0.35};">${zMeta[zk].lbl} ${on ? "✓" : ""}</button>`;
      })
      .join("");
    pillsBar.querySelectorAll(".p2-zone-toggle").forEach((btn) => {
      btn.addEventListener("click", () => toggleBehZone(btn.dataset.zone));
    });
  }

  const allBehs = state.behDistData.behaviors || [];
  const q = state.behSearch.trim().toLowerCase();

  let filtered = allBehs.filter((b) => {
    if (!state.activeBehZones.includes(b.zone)) return false;
    if (q) {
      const matchId = b.id.toLowerCase().includes(q);
      const matchFlow = b.short_flow.toLowerCase().includes(q);
      const matchObj = (b.objects_involved || []).join(" ").toLowerCase().includes(q);
      if (!matchId && !matchFlow && !matchObj) return false;
    }
    return true;
  });

  const mult = state.behSortDir === "desc" ? -1 : 1;
  filtered.sort((a, b) => {
    if (state.behSortBy === "id") return mult * (a.behavior_idx - b.behavior_idx);
    if (state.behSortBy === "TC") return mult * (a.TC - b.TC);
    if (state.behSortBy === "improvement") return mult * (a.improvement - b.improvement);
    return mult * (a.S - b.S);
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:22px;">Nessun Behavior corrisponde ai filtri selezionati.</td></tr>`;
    return;
  }

  const maxS = Math.max(1, ...allBehs.map((b) => b.S));

  tbody.innerHTML = filtered
    .map((b) => {
      const isSel = b.behavior_idx === state.selectedBehaviorIdx;
      const isChk = state.checkedBehaviorIndices.has(b.behavior_idx);
      const sBarW = Math.min(100, Math.max(5, Math.round((100 * b.S) / maxS)));
      const zBadge =
        b.zone === "low"
          ? `<span class="band-val low">🟢 Veloce</span>`
          : b.zone === "high"
          ? `<span class="band-val high">🔴 Lento</span>`
          : `<span class="band-val mid">🟡 Medio</span>`;

      const objs = (b.objects_involved || []).map((o) => `<span class="obj-chip">${o}</span>`).join("");

      const imp = b.improvement;
      const impHtml =
        imp > 0
          ? `<span class="pos-imp">⚡ Velocizza (+${formatTC(imp)})</span>`
          : imp < 0
          ? `<span class="neg-imp">🐢 Rallenta (${formatTC(imp)})</span>`
          : `<span class="muted-text">Neutro</span>`;

      return `<tr class="${isSel ? "selected-row" : ""}" data-bidx="${b.behavior_idx}">
        <td style="text-align:center;" class="chk-cell">
          <input type="checkbox" class="beh-chk" data-bidx="${b.behavior_idx}" ${isChk ? "checked" : ""} />
        </td>
        <td><span class="beh-id-badge">${b.id}</span></td>
        <td>
          <div style="font-weight:700;color:var(--text-main);">${b.short_flow}</div>
          <div style="margin-top:3px;">${zBadge} ${objs}</div>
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
        <td style="text-align:center;">
          <button class="btn btn-xs btn-primary">🔍 Vedi Grafo</button>
        </td>
      </tr>`;
    })
    .join("");

  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", (e) => {
      if (e.target.classList.contains("beh-chk") || e.target.closest(".chk-cell")) return;
      const bIdx = Number(tr.dataset.bidx);
      openBehaviorPopup(bIdx, true);
    });
  });

  tbody.querySelectorAll(".beh-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      const bIdx = Number(chk.dataset.bidx);
      if (chk.checked) state.checkedBehaviorIndices.add(bIdx);
      else state.checkedBehaviorIndices.delete(bIdx);
      updateCompareBtn();
    });
  });
}

function updateCompareBtn() {
  const cnt = state.checkedBehaviorIndices.size;
  document.getElementById("compare-count").textContent = cnt;
  document.getElementById("btn-open-compare").disabled = cnt < 2;
}

// ============================================================================
// POP-UP MODAL: EXPLICIT DIRECT BEHAVIOR GRAPH & KPIs (Synced with History)
// ============================================================================
async function openBehaviorPopup(behaviorIdx, recordHistory = true) {
  state.selectedBehaviorIdx = behaviorIdx;
  state.popupBehaviorIdx = behaviorIdx;

  const modal = document.getElementById("behavior-popup-modal");
  modal.classList.remove("hidden");

  // Highlight selected behavior in tables
  renderBehaviorsTable();
  loadSituationTable();

  const res = await fetch(`/api/phase3/behavior/${state.cfgIdx}/${behaviorIdx}?kpi=TC&threshold_pct=5`);
  if (!res.ok) return;
  const data = await res.json();
  if (data.status !== "ok") return;

  document.getElementById("insp-badge-id").textContent = data.id;
  document.getElementById("insp-title").textContent = data.description.short_name;
  document.getElementById("insp-subtitle").textContent =
    `${data.classification} — ${data.description.n_activities} attività, ${data.description.n_flows} flussi di oggetti (Livello γ: ${data.description.abstraction_level})`;
  document.querySelectorAll(".b-ref").forEach((el) => (el.textContent = data.id));

  const gs = data.global_stats;
  document.getElementById("insp-val-s").textContent = `${gs.S} PE (${gs.support_pct}%)`;
  document.getElementById("insp-val-tc").textContent = formatTC(gs.TC);
  document.getElementById("insp-val-tc-comp").textContent = formatTC(gs.TC_comp);

  const impEl = document.getElementById("insp-val-imp");
  impEl.textContent = (gs.improvement > 0 ? "+" : "") + formatTC(gs.improvement);
  impEl.className = "insp-kpi-val " + (gs.improvement > 0 ? "pos-imp" : gs.improvement < 0 ? "neg-imp" : "");

  // Render Direct Explicit Graph inside the popup
  const container = document.getElementById("insp-cy");
  if (state.inspCy) state.inspCy.destroy();
  state.inspCy = renderExplicitDagCytoscape(container, data.dag);

  setTimeout(() => {
    if (state.inspCy) {
      state.inspCy.resize();
      state.inspCy.fit(undefined, 24);
    }
  }, 60);

  // Render step-by-step plain-language flow explanation
  const stepsEl = document.getElementById("insp-steps-explanation");
  const rels = data.description.edge_relations || [];
  if (rels.length === 0) {
    stepsEl.innerHTML = `<div>• <strong>Attività singola:</strong> ${data.description.activity_sequence.join(", ")}</div>`;
  } else {
    stepsEl.innerHTML =
      `<div><strong>Passaggi del Behavior (${data.id}):</strong></div>` +
      rels
        .slice(0, 5)
        .map((r, idx) => {
          const cardDesc = r.cardinality.includes("*") ? "più oggetti (*)" : "singolo oggetto (1 ➔ 1)";
          return `<div>${idx + 1}. Da <strong>${r.from_activity}</strong> a <strong>${r.to_activity}</strong> tramite <em>${r.object_type}</em> (${cardDesc})</div>`;
        })
        .join("");
  }

  renderMiniDonut(data);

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

function buildUmlClassNodeSvg(ele, sharedSet, exclSet) {
  const actRaw = String(ele.data("activity") || ele.data("label") || "EVENTO");
  const actTitle = actRaw.toUpperCase();
  const objs = ele.data("objects") || [];
  const rows = objs.length > 0 ? objs : [{ type: "nessun oggetto", cardinality: "-" }];

  // Header & Border theme (Default Blue, Green if shared in comparison, Amber if exclusive in comparison)
  let headerBg = "#1e40af";
  let cardBorder = "#1d4ed8";
  if (exclSet.has(actRaw)) {
    headerBg = "#d97706";
    cardBorder = "#b45309";
  } else if (sharedSet.has(actRaw)) {
    headerBg = "#15803d";
    cardBorder = "#166534";
  }

  const maxObjLen = Math.max(...rows.map((o) => String(o.type || "").length), 8);
  const w = Math.max(215, Math.min(295, Math.max(actTitle.length * 8.5 + 32, maxObjLen * 7.5 + 125)));
  const headerH = 34;
  const rowH = 27;
  const padBottom = 6;
  const h = headerH + rows.length * rowH + padBottom;

  let rowsSvg = "";
  rows.forEach((obj, i) => {
    const ry = headerH + i * rowH;
    const oType = String(obj.type || "");
    const card = String(obj.cardinality || "1");
    const isMulti = card.includes("*");
    const cardText = card === "-" ? "-" : isMulti ? "molti (*)" : "singolo (1)";
    const pal = getObjectColor(oType);

    // Subtle row separator line
    const sepLine =
      i > 0
        ? `<line x1="8" y1="${ry}" x2="${w - 8}" y2="${ry}" stroke="#e2e8f0" stroke-width="1"/>`
        : "";

    // Left colored pill for the object name + Right cardinality badge
    const pillW = Math.min(w - 102, Math.max(58, oType.length * 7.2 + 24));
    rowsSvg += `
      ${sepLine}
      <!-- Colored Object Pill (Distinct color per Object!) -->
      <rect x="10" y="${ry + 4}" width="${pillW}" height="19" rx="5" fill="${pal.bg}" stroke="${pal.border}" stroke-width="1.3"/>
      <circle cx="19" cy="${ry + 13.5}" r="3.8" fill="${pal.border}"/>
      <text x="27" y="${ry + 17.5}" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="700" fill="${pal.text}">${escapeXml(oType)}</text>
      <!-- Cardinality Badge on the right -->
      <rect x="${w - 82}" y="${ry + 4.5}" width="72" height="18" rx="4" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1"/>
      <text x="${w - 46}" y="${ry + 17}" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#334155">${escapeXml(cardText)}</text>
    `;
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <!-- Card Body -->
    <rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="8" fill="#ffffff" stroke="${cardBorder}" stroke-width="2.5"/>
    <!-- UML Class Header Compartment (Event / Activity Name) -->
    <path d="M 1.5 9.5 Q 1.5 1.5 9.5 1.5 L ${w - 9.5} 1.5 Q ${w - 1.5} 1.5 ${w - 1.5} 9.5 L ${w - 1.5} ${headerH} L 1.5 ${headerH} Z" fill="${headerBg}"/>
    <text x="${w / 2}" y="22" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="800" fill="#ffffff" letter-spacing="0.4">${escapeXml(actTitle)}</text>
    <line x1="1.5" y1="${headerH}" x2="${w - 1.5}" y2="${headerH}" stroke="${cardBorder}" stroke-width="2"/>
    <!-- UML Attributes Compartment (Objects & Cardinalities) -->
    ${rowsSvg}
  </svg>`;

  return {
    uri: "data:image/svg+xml;utf8," + encodeURIComponent(svg),
    width: w,
    height: h,
  };
}

function buildExplicitDagStylesheet(sharedActs = [], exclActs = []) {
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
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet));
          }
          return ele.scratch("_umlSvg").width;
        },
        height: (ele) => {
          if (!ele.scratch("_umlSvg")) {
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet));
          }
          return ele.scratch("_umlSvg").height;
        },
        "background-image": (ele) => {
          if (!ele.scratch("_umlSvg")) {
            ele.scratch("_umlSvg", buildUmlClassNodeSvg(ele, sharedSet, exclSet));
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
        "control-point-step-size": 54,
        "target-arrow-shape": "triangle",
        "arrow-scale": 1.15,
        label: "data(label)",
        "font-size": "11px",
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
    userZoomingEnabled: false, // Prevents mouse wheel scroll from accidentally zooming the graph away!
    userPanningEnabled: true,
    minZoom: 0.35,
    maxZoom: 2.2,
    layout: {
      name: window.cytoscapeDagre ? "dagre" : "breadthfirst",
      rankDir: "LR",
      nodeSep: 70,
      rankSep: 185, // Wide horizontal gap between nodes so edge labels never get covered!
      edgeSep: 35,
      padding: 28,
    },
  });

  attachZoomToolbar(container.parentElement || container, cy);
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
// SIDE-BY-SIDE COMPARISON OF BEHAVIORS (Direct Explicit DAGs)
// ============================================================================
async function runBehaviorComparison() {
  const ids = Array.from(state.checkedBehaviorIndices);
  if (ids.length < 2) return;

  const res = await fetch(`/api/phase3/compare?cfg_idx=${state.cfgIdx}&kpi=TC&ids=${ids.join(",")}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const panel = document.getElementById("compare-inline-panel");
  panel.classList.remove("hidden");

  const ov = data.overlap;
  document.getElementById("compare-overlap-banner").innerHTML = `
    <div><strong>Attività in Comune (in verde):</strong> ${ov.shared_activities.join(", ") || "Nessuna"}</div>
    <div><strong>Esecuzioni (PE) con entrambi i Behaviors:</strong> ${ov.pe_co_occurrence_count} PE (Sovrapposizione Jaccard: ${ov.pe_jaccard_pct}%)</div>
  `;

  state.compareCyList.forEach((cy) => cy.destroy());
  state.compareCyList = [];

  const grid = document.getElementById("compare-grid");
  grid.innerHTML = data.items
    .map(
      (item, idx) => `
      <div class="compare-item-card">
        <div class="compare-item-header">
          <div>
            <span class="beh-id-badge">${item.id}</span>
            <strong style="margin-left:6px;">${item.description.short_name}</strong>
          </div>
          <span>Supporto: <strong>${item.global_stats.S} PE</strong> | TC: <strong>${formatTC(item.global_stats.TC)}</strong></span>
        </div>
        <div class="compare-cy-box" id="cmp-cy-${idx}"></div>
        <div class="compare-item-meta">
          <div><strong>Attività Esclusive (in giallo):</strong> ${item.comparison_highlights.exclusive_activities.join(", ") || "Nessuna"}</div>
          <div><strong>Impatto su TC:</strong> <span class="${item.global_stats.improvement >= 0 ? "pos-imp" : "neg-imp"}">${formatTC(item.global_stats.improvement)}</span></div>
        </div>
      </div>`
    )
    .join("");

  data.items.forEach((item, idx) => {
    const box = document.getElementById(`cmp-cy-${idx}`);
    const cy = renderExplicitDagCytoscape(
      box,
      item.dag,
      item.comparison_highlights.shared_activities,
      item.comparison_highlights.exclusive_activities
    );
    state.compareCyList.push(cy);
  });

  panel.scrollIntoView({ behavior: "smooth" });
}

// ============================================================================
// PAGE 3: PURELY VISUAL BEHAVIOR ANALYSIS (Focal Ego-Network + 4-Quadrant Bubble Map)
// ============================================================================
async function loadVisualBehaviorAnalysis() {
  const url = `/api/behavior-visual-analysis?cfg_idx=${state.cfgIdx}&min_jaccard=${state.minJaccard}&threshold_pct=${state.behThresholdPct}`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.status !== "ok") return;

  state.visualData = data;

  // Choose initial focal behavior if not set or out of range
  const behs = data.behaviors || [];
  if (
    state.focalBehaviorIdx === null ||
    !behs.some((b) => b.behavior_idx === state.focalBehaviorIdx)
  ) {
    state.focalBehaviorIdx =
      data.default_focal_idx !== undefined ? data.default_focal_idx : 0;
  }

  // Populate Focal Behavior dropdown selector (sorted with bottlenecks first)
  const selFocal = document.getElementById("select-focal-beh");
  if (selFocal) {
    const zOrder = { high: 0, low: 1, mid: 2 };
    const sortedBehs = [...behs].sort(
      (a, b) => (zOrder[a.zone] ?? 9) - (zOrder[b.zone] ?? 9) || b.S - a.S
    );
    selFocal.innerHTML = sortedBehs
      .map((b) => {
        const icon = b.zone === "high" ? "🔴" : b.zone === "low" ? "🟢" : "🟡";
        return `<option value="${b.behavior_idx}" ${
          b.behavior_idx === state.focalBehaviorIdx ? "selected" : ""
        }>${icon} ${b.id} — ${b.short_flow} (TC: ${formatTC(b.TC)})</option>`;
      })
      .join("");
  }

  renderBehaviorNetworkGraph(data);
  renderQuadrantBubbleChart(data);
}

function setFocalBehavior(bIdx) {
  state.focalBehaviorIdx = bIdx;
  const selFocal = document.getElementById("select-focal-beh");
  if (selFocal) selFocal.value = String(bIdx);
  if (state.visualData) {
    renderBehaviorNetworkGraph(state.visualData);
    renderQuadrantBubbleChart(state.visualData);
  }
}

function renderBehaviorNetworkGraph(data) {
  const container = document.getElementById("beh-network-cy");
  if (!container) return;
  if (state.netCy) state.netCy.destroy();

  const behs = data.behaviors || [];
  const centerBeh =
    behs.find((b) => b.behavior_idx === state.focalBehaviorIdx) || behs[0];
  if (!centerBeh) return;

  const allNeighbors =
    (data.focal_neighbors && data.focal_neighbors[String(centerBeh.behavior_idx)]) || [];
  const topNeighbors = allNeighbors.slice(0, state.focalTopN || 5);

  const elements = [];

  // 1. Central Focal Node placed on the LEFT column
  const centerTag =
    centerBeh.zone === "high"
      ? "🔴 COLLO DI BOTTIGLIA"
      : centerBeh.zone === "low"
      ? "🟢 BEHAVIOR VELOCE"
      : "🟡 BEHAVIOR STANDARD";

  const nCount = topNeighbors.length;
  const rowStepY = 105; // Plenty of vertical space between stacked neighbor boxes
  const totalSpanY = Math.max(0, (nCount - 1) * rowStepY);
  const centerX = 140;
  const neighborX = 650; // 510px horizontal center-to-center distance -> ~280px open corridor for edge labels!
  const midY = 260;

  elements.push({
    data: {
      id: centerBeh.id,
      behavior_idx: centerBeh.behavior_idx,
      is_center: true,
      zone: centerBeh.zone,
      short_flow: centerBeh.short_flow,
      S: centerBeh.S,
      TC: centerBeh.TC,
      label: `🎯 ${centerBeh.id}\n${centerBeh.short_flow}`,
    },
    position: { x: centerX, y: midY },
  });

  // 2. Top Connected Neighbor Nodes stacked cleanly in the RIGHT column
  const startY = midY - totalSpanY / 2;
  topNeighbors.forEach((nb, idx) => {
    const ny = startY + idx * rowStepY;

    elements.push({
      data: {
        id: nb.neighbor_id,
        behavior_idx: nb.neighbor_idx,
        is_center: false,
        zone: nb.zone,
        short_flow: nb.short_flow,
        S: nb.S,
        TC: nb.TC,
        co_pe: nb.co_pe,
        confidence_pct: nb.confidence_pct,
        combined_tc: nb.combined_tc,
        label: `${nb.neighbor_id}\n${nb.short_flow}`,
      },
      position: { x: neighborX, y: ny },
    });

    const edgeW = Math.min(7, Math.max(2.2, 1.8 + (nb.confidence_pct / 100) * 4.5));
    elements.push({
      data: {
        id: `fe_${idx}`,
        source: centerBeh.id,
        target: nb.neighbor_id,
        weight: edgeW,
        is_worse: nb.combined_tc > centerBeh.TC * 1.03,
        label: `${nb.confidence_pct}% insieme`,
      },
    });
  });

  const cy = cytoscape({
    container,
    elements,
    userZoomingEnabled: false,
    userPanningEnabled: true,
    minZoom: 0.4,
    maxZoom: 2.0,
    style: [
      // Central Focal Behavior Node
      {
        selector: "node[?is_center]",
        style: {
          shape: "round-rectangle",
          width: 210,
          height: 56,
          label: "data(label)",
          "text-valign": "center",
          "text-halign": "center",
          "text-wrap": "wrap",
          "text-max-width": "195px",
          "font-size": "12px",
          "font-weight": "bold",
          color: "#0f172a",
          "background-color": (ele) => {
            const z = ele.data("zone");
            if (z === "low") return "#bbf7d0";
            if (z === "high") return "#fecaca";
            return "#fef08a";
          },
          "border-width": 3.5,
          "border-color": (ele) => {
            const z = ele.data("zone");
            if (z === "low") return "#15803d";
            if (z === "high") return "#b91c1c";
            return "#a16207";
          },
        },
      },
      // Surrounding Connected Neighbor Nodes
      {
        selector: "node[!is_center]",
        style: {
          shape: "round-rectangle",
          width: 195,
          height: 50,
          label: "data(label)",
          "text-valign": "center",
          "text-halign": "center",
          "text-wrap": "wrap",
          "text-max-width": "182px",
          "font-size": "11px",
          "font-weight": "bold",
          color: "#0f172a",
          "background-color": (ele) => {
            const z = ele.data("zone");
            if (z === "low") return "#dcfce7";
            if (z === "high") return "#fee2e2";
            return "#fef9c3";
          },
          "border-width": 2.5,
          "border-color": (ele) => {
            const z = ele.data("zone");
            if (z === "low") return "#16a34a";
            if (z === "high") return "#dc2626";
            return "#ca8a04";
          },
        },
      },
      {
        selector: "edge",
        style: {
          "curve-style": "bezier",
          "target-arrow-shape": "triangle",
          "arrow-scale": 1.1,
          width: "data(weight)",
          "line-color": (ele) => (ele.data("is_worse") ? "#dc2626" : "#2563eb"),
          "target-arrow-color": (ele) => (ele.data("is_worse") ? "#dc2626" : "#2563eb"),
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
    layout: {
      name: "preset",
      padding: 28,
    },
  });

  cy.fit(undefined, 28);
  attachZoomToolbar(container.parentElement || container, cy);

  const tooltip = document.getElementById("net-hover-tooltip");

  cy.on("mouseover", "node", (evt) => {
    const d = evt.target.data();
    if (!tooltip) return;
    if (d.is_center) {
      tooltip.innerHTML = `
        <div style="font-weight:800;font-size:13px;">🎯 Behavior Centrale: ${d.id}</div>
        <div style="color:#cbd5e1;">${d.short_flow}</div>
        <div style="margin-top:3px;">👉 <strong>Clicca su questo blocco centrale</strong> per aprire il Pop-up con il Grafo delle sue Attività</div>
      `;
    } else {
      tooltip.innerHTML = `
        <div style="font-weight:800;font-size:13px;">🔗 Behavior Collegato: ${d.id}</div>
        <div style="color:#cbd5e1;">Si verifica insieme a ${centerBeh.id} nel <strong>${d.confidence_pct}%</strong> dei casi (${d.co_pe} PE)</div>
        <div style="margin-top:3px;">👉 <strong>Clicca su questo nodo</strong> per metterlo al centro del Grafo Focale!</div>
      `;
    }
    tooltip.classList.remove("hidden");
  });

  cy.on("mouseout", "node", () => {
    tooltip?.classList.add("hidden");
  });

  cy.on("tap", "node", (evt) => {
    const d = evt.target.data();
    if (d.is_center) {
      // Clicking the central focal behavior opens its activity graph popup!
      openBehaviorPopup(Number(d.behavior_idx), true);
    } else {
      // Clicking any neighbor shifts the focus of the star onto that neighbor!
      setFocalBehavior(Number(d.behavior_idx));
    }
  });

  state.netCy = cy;
}

function renderQuadrantBubbleChart(data) {
  const canvas = document.getElementById("beh-quadrant-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (state.quadrantChart) state.quadrantChart.destroy();

  const allowedZones = new Set(state.visZonesFilter);
  const allBubbles = data.bubbles || [];
  const bubbles = allBubbles
    .filter((b) => allowedZones.has(b.zone))
    .map((b) => ({ ...b, r: Math.max(6, Math.round(b.r * 0.78)) })); // Slightly tighter radii to reduce overlap

  const meanTC = data.mean_tc || 0;
  const meanS = data.mean_support || 0;

  // Compute tight X-axis bounds from actual Behavior TCs so bubbles spread across the full width!
  const allX = allBubbles.map((b) => b.x);
  const minX = allX.length ? Math.min(...allX) : 0;
  const maxX = allX.length ? Math.max(...allX) : 100;
  const spanX = Math.max(1, maxX - minX);
  const axisMinX = Math.max(0, minX - spanX * 0.10);
  const axisMaxX = maxX + spanX * 0.10;

  const quadrantBgPlugin = {
    id: "quadrantBackgrounds",
    beforeDraw(chart) {
      const { ctx: c, chartArea, scales } = chart;
      if (!chartArea || !scales.x || !scales.y) return;

      const xMid = Math.max(chartArea.left, Math.min(chartArea.right, scales.x.getPixelForValue(meanTC)));
      const yMid = Math.max(chartArea.top, Math.min(chartArea.bottom, scales.y.getPixelForValue(meanS)));

      c.save();

      // Top-Left (High Support, Low TC -> Fast Core Pillars: soft green)
      c.fillStyle = "rgba(34, 197, 94, 0.08)";
      c.fillRect(chartArea.left, chartArea.top, xMid - chartArea.left, yMid - chartArea.top);

      // Top-Right (High Support, High TC -> Critical Systemic Bottlenecks: soft red)
      c.fillStyle = "rgba(239, 68, 68, 0.10)";
      c.fillRect(xMid, chartArea.top, chartArea.right - xMid, yMid - chartArea.top);

      // Bottom-Left (Low Support, Low TC -> Fast Niche: soft blue/green)
      c.fillStyle = "rgba(59, 130, 246, 0.05)";
      c.fillRect(chartArea.left, yMid, xMid - chartArea.left, chartArea.bottom - yMid);

      // Bottom-Right (Low Support, High TC -> Rare Anomalies: soft amber)
      c.fillStyle = "rgba(234, 179, 8, 0.09)";
      c.fillRect(xMid, yMid, chartArea.right - xMid, chartArea.bottom - yMid);

      // Dashed Crosshair Lines (Mean TC vertical, Mean Support horizontal)
      c.setLineDash([6, 4]);
      c.lineWidth = 1.6;
      c.strokeStyle = "#475569";

      c.beginPath();
      c.moveTo(xMid, chartArea.top);
      c.lineTo(xMid, chartArea.bottom);
      c.moveTo(chartArea.left, yMid);
      c.lineTo(chartArea.right, yMid);
      c.stroke();

      // Quadrant Corner Watermark Labels
      c.font = "bold 11.5px Inter, sans-serif";
      c.fillStyle = "#15803d";
      c.textAlign = "left";
      c.fillText("🚀 PILASTRI VELOCI (Frequenti & Rapidi)", chartArea.left + 10, chartArea.top + 18);

      c.fillStyle = "#b91c1c";
      c.textAlign = "right";
      c.fillText("🚨 COLLI DI BOTTIGLIA CRITICI (Frequenti & Lenti)", chartArea.right - 10, chartArea.top + 18);

      c.fillStyle = "#0369a1";
      c.textAlign = "left";
      c.fillText("💡 RAPIDI RARI (Nicchia)", chartArea.left + 10, chartArea.bottom - 10);

      c.fillStyle = "#a16207";
      c.textAlign = "right";
      c.fillText("⚠️ ANOMALIE LENTE (Rari & Lenti)", chartArea.right - 10, chartArea.bottom - 10);

      c.restore();
    },
    afterDatasetsDraw(chart) {
      // Anti-collision label placement: sort points by radius descending and only draw labels that don't collide!
      const { ctx: c } = chart;
      const meta = chart.getDatasetMeta(0);
      c.save();
      c.font = "bold 10.5px Inter, sans-serif";
      c.fillStyle = "#0f172a";
      c.textAlign = "center";
      c.textBaseline = "middle";

      const placedBoxes = [];
      const candidates = meta.data
        .map((pt, idx) => ({ pt, b: bubbles[idx] }))
        .filter((item) => item.b && item.pt)
        .sort((a, b) => b.b.r - a.b.r);

      candidates.forEach(({ pt, b }) => {
        if (b.r < 9 && b.zone === "mid") return;
        const boxW = 26;
        const boxH = 14;
        const x1 = pt.x - boxW / 2;
        const y1 = pt.y - boxH / 2;
        const x2 = pt.x + boxW / 2;
        const y2 = pt.y + boxH / 2;

        const collides = placedBoxes.some(
          (box) => !(x2 < box.x1 || x1 > box.x2 || y2 < box.y1 || y1 > box.y2)
        );
        if (!collides) {
          c.fillText(b.id, pt.x, pt.y);
          placedBoxes.push({ x1: x1 - 4, y1: y1 - 4, x2: x2 + 4, y2: y2 + 4 });
        }
      });
      c.restore();
    },
  };

  const bgColors = bubbles.map((b) => {
    if (b.zone === "low") return "rgba(34, 197, 94, 0.80)";
    if (b.zone === "high") return "rgba(239, 68, 68, 0.85)";
    return "rgba(250, 204, 21, 0.72)";
  });

  const borderColors = bubbles.map((b) => {
    if (b.zone === "low") return "#15803d";
    if (b.zone === "high") return "#b91c1c";
    return "#a16207";
  });

  state.quadrantChart = new Chart(ctx, {
    type: "bubble",
    data: {
      datasets: [
        {
          label: "Behaviors",
          data: bubbles,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 2,
          hoverRadius: 5,
        },
      ],
    },
    plugins: [quadrantBgPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (_e, els) => {
        if (!els || !els.length) return;
        const b = bubbles[els[0].index];
        if (b) {
          if (state.focalBehaviorIdx === b.behavior_idx) {
            openBehaviorPopup(b.behavior_idx, true);
          } else {
            setFocalBehavior(b.behavior_idx);
          }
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
              const qName =
                b.quadrant === "critical_bottleneck"
                  ? "🚨 Collo di Bottiglia Critico"
                  : b.quadrant === "fast_pillar"
                  ? "🚀 Pilastro Veloce"
                  : b.quadrant === "rare_anomaly"
                  ? "⚠️ Anomalia Rara Lenta"
                  : "💡 Rapido di Nicchia";
              return `${qName} (Clicca sulla bolla per aprire il Grafo)`;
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
            text: "Tempo di Completamento Medio (TC) ➔ Più a destra = Più lento",
            font: { size: 11.5, weight: "bold" },
          },
          ticks: {
            maxTicksLimit: 7,
            callback: (v) => formatTC(v),
          },
          grid: { display: false },
        },
        y: {
          title: {
            display: true,
            text: "Frequenza / Supporto (S) ➔ Più in alto = Più frequente",
            font: { size: 11.5, weight: "bold" },
          },
          ticks: { display: false },
          grid: { display: false },
        },
      },
    },
  });
}

// ============================================================================
// PAGE 4: MULTI-LEVEL ABSTRACTION EXPLORER (GAMMA)
// ============================================================================
function renderAbstractionsTab() {
  if (!state.meta) return;
  const hBar = document.getElementById("abstraction-hierarchies-bar");
  const types = state.meta.types || [];
  const levelNames = state.meta.level_names || {};
  const currentCfgObj = state.meta.configurations[state.cfgIdx] || { cfg: [] };

  hBar.innerHTML = types
    .map((t, tIdx) => {
      const levels = levelNames[t] || [];
      const activeLv = currentCfgObj.cfg[tIdx];
      const pills = levels
        .map(
          (lvName, lvIdx) =>
            `<span class="band-val ${lvIdx === activeLv ? "low" : ""}" style="${
              lvIdx === activeLv ? "border:1.5px solid #16a34a;" : "background:#f1f5f9;color:#475569;"
            }">Lv.${lvIdx}: ${lvName}</span>`
        )
        .join(" ➔ ");
      return `
        <div class="hier-card">
          <div style="font-weight:800;font-size:13px;margin-bottom:6px;">📦 Oggetto: <span style="color:var(--primary);">${t}</span></div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;font-size:11.5px;">${pills}</div>
        </div>
      `;
    })
    .join("");

  const tbody = document.getElementById("abstractions-tbody");
  tbody.innerHTML = state.meta.configurations
    .map((c) => {
      const isCurrent = c.cfg_idx === state.cfgIdx;
      return `<tr class="${isCurrent ? "selected-row" : ""}" data-cidx="${c.cfg_idx}" style="cursor:pointer;">
        <td><strong>#${c.cfg_idx}</strong></td>
        <td><code>(${c.cfg.join(", ")})</code></td>
        <td><strong>${c.label}</strong></td>
        <td style="text-align:center;"><span class="band-val ${c.n_behaviors > 0 ? "low" : "mid"}">${c.n_behaviors} Behaviors</span></td>
        <td style="text-align:center;">${c.K}</td>
        <td style="text-align:center;">${(c.compression * 100).toFixed(1)}%</td>
        <td style="text-align:center;">
          <button class="btn btn-xs ${isCurrent ? "btn-primary" : ""}">${isCurrent ? "✓ Attiva" : "Seleziona"}</button>
        </td>
      </tr>`;
    })
    .join("");

  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => {
      state.cfgIdx = Number(tr.dataset.cidx);
      document.getElementById("select-cfg").value = state.cfgIdx;
      state.selectedBehaviorIdx = 0;
      state.checkedBehaviorIndices.clear();
      updateCompareBtn();
      switchTab("tab-page1", false);
      refreshAll(true);
    });
  });
}

// ============================================================================
// UI EVENTS & TAB SWITCHING
// ============================================================================
function switchTab(tabId, recordHistory = true) {
  state.activeTab = tabId;
  document.querySelectorAll(".main-tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });
  ["tab-page1", "tab-behaviors", "tab-visual", "tab-abstractions"].forEach((id) => {
    document.getElementById(id)?.classList.toggle("hidden", id !== tabId);
  });

  if (tabId === "tab-visual") {
    loadVisualBehaviorAnalysis();
  } else if (tabId === "tab-page1") {
    setTimeout(() => {
      if (state.behDistChart) state.behDistChart.resize();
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

  document.getElementById("select-cfg").addEventListener("change", (e) => {
    state.cfgIdx = Number(e.target.value);
    state.selectedBehaviorIdx = 0;
    state.checkedBehaviorIndices.clear();
    updateCompareBtn();
    state.peOffset = 0;
    refreshAll(true);
  });

  document.getElementById("select-unit-fmt").addEventListener("change", (e) => {
    state.unitFmt = e.target.value;
    refreshAll(false);
  });

  // Behavior distribution threshold & zone cards
  document.getElementById("btn-apply-beh-threshold").addEventListener("click", () => {
    state.behThresholdPct = Number(document.getElementById("input-beh-threshold").value) || 20.0;
    loadBehaviorDistributionAndList();
  });

  ["low", "mid", "high"].forEach((zk) => {
    document.getElementById(`bcard-${zk}`)?.addEventListener("click", () => toggleBehZone(zk));
  });

  document.getElementById("btn-reset-beh-zones").addEventListener("click", () => {
    state.activeBehZones = ["low", "mid", "high"];
    ["low", "mid", "high"].forEach((zk) => document.getElementById(`bcard-${zk}`)?.classList.add("active"));
    if (state.behDistData) {
      renderBehaviorDistributionChart(state.behDistData);
      renderBehaviorsTable();
    }
    pushAppHistory();
  });

  // Button on Page 1 to jump to Behaviors List (with browser Back button support!)
  document.getElementById("btn-goto-behaviors-list")?.addEventListener("click", () => {
    switchTab("tab-behaviors", true);
  });

  // Behaviors table filters & sorting
  document.getElementById("beh-search").addEventListener("input", (e) => {
    state.behSearch = e.target.value;
    renderBehaviorsTable();
  });

  document.getElementById("beh-sort-by").addEventListener("change", (e) => {
    state.behSortBy = e.target.value;
    renderBehaviorsTable();
  });

  document.getElementById("beh-sort-dir").addEventListener("click", (e) => {
    state.behSortDir = state.behSortDir === "desc" ? "asc" : "desc";
    e.currentTarget.textContent = state.behSortDir === "desc" ? "▼ Desc" : "▲ Asc";
    renderBehaviorsTable();
  });

  // Pop-up modal controls
  document.getElementById("btn-fit-dag").addEventListener("click", () => {
    if (state.inspCy) state.inspCy.fit(undefined, 24);
  });

  document.getElementById("btn-close-beh-popup").addEventListener("click", () => {
    closeBehaviorPopup(true);
  });

  document.getElementById("behavior-popup-modal").addEventListener("click", (e) => {
    if (e.target.id === "behavior-popup-modal") {
      closeBehaviorPopup(true);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.popupBehaviorIdx !== null) {
      closeBehaviorPopup(true);
    }
  });

  document.getElementById("btn-open-compare").addEventListener("click", () => {
    runBehaviorComparison();
  });

  document.getElementById("btn-clear-compare").addEventListener("click", () => {
    document.getElementById("compare-inline-panel").classList.add("hidden");
  });

  // Situation Table controls
  let peTimer = null;
  document.getElementById("pe-search").addEventListener("input", (e) => {
    clearTimeout(peTimer);
    peTimer = setTimeout(() => {
      state.peSearch = e.target.value;
      state.peOffset = 0;
      loadSituationTable();
    }, 200);
  });

  document.getElementById("pe-sort-by").addEventListener("change", (e) => {
    state.peSortBy = e.target.value;
    state.peOffset = 0;
    loadSituationTable();
  });

  document.getElementById("pe-sort-dir").addEventListener("click", (e) => {
    state.peSortDir = state.peSortDir === "asc" ? "desc" : "asc";
    e.currentTarget.textContent = state.peSortDir === "asc" ? "▲ Asc" : "▼ Desc";
    state.peOffset = 0;
    loadSituationTable();
  });

  document.getElementById("pe-prev-page").addEventListener("click", () => {
    state.peOffset = Math.max(0, state.peOffset - state.peLimit);
    loadSituationTable();
  });

  document.getElementById("pe-next-page").addEventListener("click", () => {
    state.peOffset += state.peLimit;
    loadSituationTable();
  });

  // Focal Behavior Ego-Network controls & Zone Filters
  document.getElementById("select-focal-beh")?.addEventListener("change", (e) => {
    setFocalBehavior(Number(e.target.value));
  });

  document.getElementById("select-focal-topn")?.addEventListener("change", (e) => {
    state.focalTopN = Number(e.target.value) || 5;
    if (state.visualData) {
      renderBehaviorNetworkGraph(state.visualData);
    }
  });

  document.getElementById("btn-inspect-focal-beh")?.addEventListener("click", () => {
    if (state.focalBehaviorIdx !== null) {
      openBehaviorPopup(state.focalBehaviorIdx, true);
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
        renderQuadrantBubbleChart(state.visualData);
      }
    });
  });

  // Loader Modal
  const modal = document.getElementById("loader-modal");
  document.getElementById("btn-open-loader").addEventListener("click", () => modal.classList.remove("hidden"));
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
      await loadMetadata();
      await refreshAll(true);
      modal.classList.add("hidden");
    }
  });
}

document.addEventListener("DOMContentLoaded", initApp);
