/* ==========================================================================
   Big Data OCPM Behavior Tool — Frontend Interactive Controller
   Implements Phase 1 (Situation Table + Gaussian Tripartite Filter),
   Phase 2 (Multi-band Comparative Behaviors Table & Synthetic Dashboard),
   and Phase 3 (Object-Centric Petri Net Inspection & Side-by-Side Comparison).
   ========================================================================== */

if (window.cytoscape && window.cytoscapeDagre) {
  window.cytoscape.use(window.cytoscapeDagre);
}

const state = {
  meta: null,
  cfgIdx: 0,
  kpiKey: "TC",
  unitFmt: "pretty", // 'pretty' | 'raw'
  filterMethod: "quantile", // 'quantile' | 'sigma'
  thresholdPct: 5.0,
  kSigma: 1.5,
  activeZones: ["low", "mid", "high"], // 1, 2 or 3 selected zones

  // Situation Table state
  peSearch: "",
  peSortBy: "pe_idx",
  peSortDir: "asc",
  peOffset: 0,
  peLimit: 60,

  // Behaviors Table state
  behSortBy: "S",
  behSortDir: "desc",
  behSortZone: "selected",
  behaviorsData: null,

  // Detail & Comparison state
  selectedBehaviorIdx: 0,
  detailGraphMode: "ocpn", // 'ocpn' | 'dag'
  lastDetailData: null,
  checkedBehaviorIndices: new Set(),

  // Chart & Cytoscape instances
  gaussianChart: null,
  scatterChart: null,
  pieChart: null,
  detailCy: null,
  compareCyList: [],
};

// Object type palette for Petri Net Places & Edges
const OBJECT_PALETTE = [
  { bg: "#dbeafe", border: "#2563eb", text: "#1e3a8a" },
  { bg: "#fef3c7", border: "#d97706", text: "#78350f" },
  { bg: "#dcfce7", border: "#16a34a", text: "#14532d" },
  { bg: "#f3e8ff", border: "#9333ea", text: "#581c87" },
  { bg: "#ffe4e6", border: "#e11d48", text: "#881337" },
  { bg: "#ccfbf1", border: "#0d9488", text: "#134e4a" },
];

function getObjectColor(objType) {
  if (!objType) return OBJECT_PALETTE[0];
  const types = (state.meta && state.meta.types) || [];
  let idx = types.indexOf(objType);
  if (idx < 0) {
    let hash = 0;
    for (let i = 0; i < objType.length; i++) hash = (hash * 31 + objType.charCodeAt(i)) | 0;
    idx = Math.abs(hash);
  }
  return OBJECT_PALETTE[idx % OBJECT_PALETTE.length];
}

function formatKpi(val, kpiKeyOverride) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "-";
  const num = Number(val);
  const kKey = kpiKeyOverride || state.kpiKey;
  const kpiObj = state.meta?.kpis?.find((k) => k.key === kKey);
  const unit = kpiObj ? kpiObj.unit : kKey === "TC" ? "s" : kKey === "C" ? "€" : "";

  if (unit === "s" && state.unitFmt === "pretty") {
    const sign = num < 0 ? "-" : "";
    const av = Math.abs(num);
    if (av >= 86400) return `${sign}${(av / 86400).toFixed(2)} g`;
    if (av >= 3600) return `${sign}${(av / 3600).toFixed(2)} h`;
    if (av >= 60) return `${sign}${(av / 60).toFixed(1)} min`;
    return `${sign}${av.toFixed(1)} s`;
  }
  if (unit === "€") {
    return `${num.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  }
  return num.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildFilterQueryParams() {
  const params = new URLSearchParams();
  params.set("cfg_idx", state.cfgIdx);
  params.set("kpi", state.kpiKey);
  params.set("method", state.filterMethod);
  params.set("threshold_pct", state.thresholdPct);
  params.set("k_sigma", state.kSigma);
  params.set("zones", state.activeZones.join(","));
  return params;
}

// ============================================================================
// INITIALIZATION & META LOADING
// ============================================================================
async function initApp() {
  bindUIEvents();
  await loadMetadata();
  await refreshAllViews();
}

async function loadMetadata() {
  const res = await fetch("/api/meta");
  const data = await res.json();
  state.meta = data;

  const badge = document.getElementById("dataset-badge");
  const sqliteInfo = data.sqlite_file ? ` | OCEL: ${data.sqlite_file}` : "";
  badge.textContent = `Dataset: ${data.pkl_file || "Bundle"} (${data.n_executions} PE, ${data.n_events} Eventi, ${data.n_objects} Oggetti — Leading: ${data.leading_type}${sqliteInfo})`;

  document.getElementById("input-folder-path").value = data.data_dir || "";

  // Populate Configuration (gamma) selector
  const selCfg = document.getElementById("select-cfg");
  selCfg.innerHTML = "";
  let firstInteresting = 0;
  data.configurations.forEach((c, idx) => {
    if (c.n_behaviors > 0 && firstInteresting === 0 && idx > 0 && data.configurations[0].n_behaviors === 0) {
      firstInteresting = idx;
    }
    const opt = document.createElement("option");
    opt.value = c.cfg_idx;
    opt.textContent = `[γ #${c.cfg_idx}] (${c.cfg.join(",")}) ${c.label} — ${c.n_behaviors} Behaviors (K=${c.K})`;
    selCfg.appendChild(opt);
  });
  state.cfgIdx = firstInteresting;
  selCfg.value = state.cfgIdx;

  // Populate KPI selector
  const selKpi = document.getElementById("select-kpi");
  selKpi.innerHTML = "";
  data.kpis.forEach((k) => {
    const opt = document.createElement("option");
    opt.value = k.key;
    opt.textContent = k.label;
    selKpi.appendChild(opt);
  });
  state.kpiKey = data.primary_kpi || "TC";
  selKpi.value = state.kpiKey;
}

async function refreshAllViews() {
  await Promise.all([
    loadDistributionAndZones(),
    loadSituationTable(),
    loadBehaviorsTable(),
  ]);
  await loadBehaviorDetail(state.selectedBehaviorIdx);
  if (!document.getElementById("compare-behaviors-panel").classList.contains("hidden") && state.checkedBehaviorIndices.size >= 2) {
    await runBehaviorComparison();
  }
}

// ============================================================================
// PHASE 1.1: GAUSSIAN KPI DISTRIBUTION & TRIPARTITE FILTER
// ============================================================================
async function loadDistributionAndZones() {
  const params = buildFilterQueryParams();
  const res = await fetch(`/api/phase1/distribution?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const part = data.partition;
  document.getElementById("lbl-low-cut").textContent = formatKpi(part.low_cut);
  document.getElementById("lbl-mean-val").textContent = formatKpi(part.mean);
  document.getElementById("lbl-high-cut").textContent = formatKpi(part.high_cut);

  const halfTail = (part.threshold_pct / 2).toFixed(1);
  const midPct = (100 - part.threshold_pct).toFixed(1);
  document.getElementById("tail-split-hint").textContent = `(${halfTail}% sx | ${midPct}% media | ${halfTail}% dx)`;

  // Update zone pills metadata
  const zLow = part.zones.low;
  const zMid = part.zones.mid;
  const zHigh = part.zones.high;
  document.getElementById("pill-low-meta").textContent = `Zona 1 (Fast) — ${zLow.count} PE (${zLow.pct}%)`;
  document.getElementById("pill-mid-meta").textContent = `Zona 2 (In-Control) — ${zMid.count} PE (${zMid.pct}%)`;
  document.getElementById("pill-high-meta").textContent = `Zona 3 (Slow) — ${zHigh.count} PE (${zHigh.pct}%)`;

  renderGaussianChart(part);
}

function renderGaussianChart(part) {
  const ctx = document.getElementById("gaussian-chart").getContext("2d");
  const bins = part.distribution_bins || [];

  const labels = bins.map((b) => formatKpi(b.center));
  const barData = bins.map((b) => b.count);
  const gaussData = bins.map((b) => b.gaussian);

  const barColors = bins.map((b) => {
    const isSelected = state.activeZones.includes(b.zone);
    const alpha = isSelected ? 0.78 : 0.18;
    if (b.zone === "low") return `rgba(34, 197, 94, ${alpha})`;
    if (b.zone === "high") return `rgba(239, 68, 68, ${alpha})`;
    return `rgba(234, 179, 8, ${alpha})`;
  });

  const barBorders = bins.map((b) => {
    if (b.zone === "low") return "#16a34a";
    if (b.zone === "high") return "#dc2626";
    return "#ca8a04";
  });

  if (state.gaussianChart) {
    state.gaussianChart.destroy();
  }

  state.gaussianChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "line",
          label: "Curva Gaussiana Stimata",
          data: gaussData,
          borderColor: "#1e293b",
          borderWidth: 2.2,
          pointRadius: 0,
          tension: 0.4,
          fill: false,
          order: 1,
        },
        {
          type: "bar",
          label: "Process Executions (PE)",
          data: barData,
          backgroundColor: barColors,
          borderColor: barBorders,
          borderWidth: 1,
          barPercentage: 1.0,
          categoryPercentage: 0.96,
          order: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      onClick: (_evt, elements) => {
        if (!elements || !elements.length) return;
        const binIdx = elements[0].index;
        const clickedZone = bins[binIdx]?.zone;
        if (clickedZone) {
          toggleZoneSelection(clickedZone);
        }
      },
      plugins: {
        legend: {
          display: true,
          position: "top",
          labels: { boxWidth: 12, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            title: (items) => {
              const b = bins[items[0].dataIndex];
              const zName = b.zone === "low" ? "Sotto media (Fast)" : b.zone === "high" ? "Sopra media (Slow)" : "In media";
              return `Intervallo: ${formatKpi(b.start)} — ${formatKpi(b.end)} [${zName}]`;
            },
          },
        },
      },
      scales: {
        x: {
          ticks: { maxTicksLimit: 8, font: { size: 10 } },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: "N° Process Executions", font: { size: 11 } },
          ticks: { font: { size: 10 } },
        },
      },
    },
  });
}

// ============================================================================
// PHASE 1.2: SITUATION TABLE (Mockup 2.2: Features B1..BN | KPI: TC, C, S)
// ============================================================================
async function loadSituationTable() {
  const params = buildFilterQueryParams();
  params.set("search", state.peSearch);
  params.set("sort_by", state.peSortBy);
  params.set("sort_dir", state.peSortDir);
  params.set("offset", state.peOffset);
  params.set("limit", state.peLimit);

  const res = await fetch(`/api/phase1/situation-table?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const thead = document.getElementById("situation-thead");
  const tbody = document.getElementById("situation-tbody");
  const nCols = data.behavior_headers.length;

  // Build 2-level header matching Mockup p.6 ("Features" over B1..BN, "KPI" over TC, C, S)
  let trGroup = `<tr>
    <th rowspan="2" class="sticky-col-left">PE</th>
    <th colspan="${Math.max(1, nCols)}" class="group-header-features">Features (Behaviors B<sub>1</sub> &hellip; B<sub>${nCols}</sub>)</th>
    <th colspan="3" class="group-header-kpi">KPI</th>
  </tr>`;

  let trSub = `<tr>`;
  if (nCols === 0) {
    trSub += `<th>Nessun Behavior</th>`;
  } else {
    data.behavior_headers.forEach((bh) => {
      trSub += `<th title="Clicca per ispezionare ${bh.id} (Supporto globale: ${bh.support_global})" class="beh-col-header" data-bidx="${bh.behavior_idx}" style="cursor:pointer;">${bh.id}</th>`;
    });
  }
  trSub += `
    <th class="kpi-col-first" title="Tempo di Completamento (Completion Time)">TC</th>
    <th title="Costo Ordine / Process Execution">C</th>
    <th title="Supporto PE (Numero di Behaviors attivi nella PE)">S</th>
  </tr>`;
  thead.innerHTML = trGroup + trSub;

  // Bind click on Behavior column headers in Situation Table
  thead.querySelectorAll(".beh-col-header").forEach((th) => {
    th.addEventListener("click", () => {
      const bIdx = Number(th.dataset.bidx);
      state.selectedBehaviorIdx = bIdx;
      loadBehaviorDetail(bIdx);
      document.getElementById("single-behavior-panel").scrollIntoView({ behavior: "smooth" });
    });
  });

  // Render rows
  if (!data.rows.length) {
    tbody.innerHTML = `<tr><td colspan="${nCols + 4}" style="text-align:center;padding:20px;">Nessuna Process Execution trovata nei filtri selezionati.</td></tr>`;
  } else {
    const htmlRows = data.rows.map((r) => {
      const dotClass = r.zone === "low" ? "dot-low" : r.zone === "high" ? "dot-high" : "dot-mid";
      const featCells = nCols === 0
        ? `<td class="cell-n">-</td>`
        : r.features.map((f) => `<td class="${f === "Y" ? "cell-y" : "cell-n"}">${f}</td>`).join("");

      return `<tr>
        <td class="sticky-col-left" title="Oggetto Leading: ${r.leading_object}">
          <span class="zone-tag-dot ${dotClass}"></span>${r.pe_id}
          <small style="color:#64748b;font-weight:400;margin-left:4px;">(${r.leading_object})</small>
        </td>
        ${featCells}
        <td class="kpi-cell-first" style="text-align:right;font-weight:600;">${formatKpi(r.TC, "TC")}</td>
        <td style="text-align:right;">${formatKpi(r.C, "C")}</td>
        <td style="text-align:center;font-weight:700;">${r.S}</td>
      </tr>`;
    });
    tbody.innerHTML = htmlRows.join("");
  }

  // Update pagination footer
  const start = data.total_filtered === 0 ? 0 : data.offset + 1;
  const end = Math.min(data.offset + data.limit, data.total_filtered);
  document.getElementById("pe-pagination-info").textContent = `Mostrando ${start} - ${end} di ${data.total_filtered} PE filtrate (su ${data.total_executions} totali)`;
  const pageNum = Math.floor(data.offset / data.limit) + 1;
  const totalPages = Math.max(1, Math.ceil(data.total_filtered / data.limit));
  document.getElementById("pe-page-label").textContent = `Pag. ${pageNum} / ${totalPages}`;
  document.getElementById("pe-prev-page").disabled = data.offset <= 0;
  document.getElementById("pe-next-page").disabled = data.offset + data.limit >= data.total_filtered;
}

// ============================================================================
// PHASE 2: BEHAVIORS PROFILING & MULTI-BAND COMPARATIVE TABLE (Mockup p.6-7)
// ============================================================================
async function loadBehaviorsTable() {
  const params = buildFilterQueryParams();
  params.set("sort_by", state.behSortBy);
  params.set("sort_dir", state.behSortDir);
  if (state.behSortZone && state.behSortZone !== "selected") {
    params.set("sort_zone", state.behSortZone);
  }

  const res = await fetch(`/api/phase2/behaviors?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  state.behaviorsData = data;
  renderActiveZoneBadges(data.active_zones);
  renderBehaviorsSummaryStrip(data);
  renderBehaviorsRows(data);
}

function renderActiveZoneBadges(zones) {
  const container = document.getElementById("behaviors-active-badges");
  const labels = {
    low: "TC sotto media (Fast)",
    mid: "TC in media (Mainstream)",
    high: "TC sopra media (Slow)",
  };
  container.innerHTML = zones
    .map(
      (z) => `<span class="zone-badge ${z}">
        <span class="zone-tag-dot dot-${z}"></span>${labels[z] || z}
      </span>`
    )
    .join("");
}

function renderBehaviorsSummaryStrip(data) {
  const strip = document.getElementById("behaviors-kpi-strip");
  const zones = data.active_zones;
  const zSummaries = data.summaries.zones;
  const selSum = data.summaries.selected;

  function renderBandPills(formatter) {
    if (zones.length <= 1) {
      const zKey = zones[0] || "mid";
      return `<div class="summary-box-main">${formatter(zSummaries[zKey])}</div>`;
    }
    const pills = zones
      .map((z) => `<span class="band-val ${z}" title="Fascia ${z}">${formatter(zSummaries[z])}</span>`)
      .join("");
    return `<div class="summary-box-bands">${pills}</div>`;
  }

  // The 5 boxes from Mockup p.6 & p.7 + Behavioral Density (Phase 1.2)
  strip.innerHTML = `
    <div class="summary-box">
      <div class="summary-box-title">Behaviors con S &gt; 0</div>
      ${renderBandPills((s) => s.active_label)}
      <small class="muted-text">Totale combinato: ${selSum.active_label}</small>
    </div>
    <div class="summary-box">
      <div class="summary-box-title">Supporto medio</div>
      ${renderBandPills((s) => s.support_mean)}
      <small class="muted-text">PE nella fascia: ${zones.map((z) => zSummaries[z].n_pe).join(" | ")}</small>
    </div>
    <div class="summary-box">
      <div class="summary-box-title">TC medio</div>
      ${renderBandPills((s) => formatKpi(s.tc_mean_behaviors))}
      <small class="muted-text">Media sui behaviors attivi</small>
    </div>
    <div class="summary-box">
      <div class="summary-box-title">TC<sub>comp</sub> medio</div>
      ${renderBandPills((s) => formatKpi(s.tc_comp_mean_behaviors))}
      <small class="muted-text">Media complemento</small>
    </div>
    <div class="summary-box">
      <div class="summary-box-title">TC<sub>comp</sub> - TC medio</div>
      ${renderBandPills((s) => formatKpi(s.improvement_mean_behaviors))}
      <small class="muted-text">Impatto medio velocità</small>
    </div>
    <div class="summary-box">
      <div class="summary-box-title">Densità Comportamentale</div>
      ${renderBandPills((s) => `${s.behavioral_density} B/PE`)}
      <small class="muted-text">Costo medio: ${formatKpi(selSum.pe_cost_mean, "C")}</small>
    </div>
  `;
}

function renderMetricCellForZones(beh, metricKey, zones, isKpiFormatted) {
  if (zones.length === 1) {
    const z = zones[0];
    const val = beh.zones[z][metricKey];
    const text = isKpiFormatted ? formatKpi(val) : val;
    if (metricKey === "improvement") {
      const cls = val > 0 ? "pos-imp" : val < 0 ? "neg-imp" : "";
      return `<span class="${cls}">${text}</span>`;
    }
    return `<span class="band-val ${z}">${text}</span>`;
  }

  // Multi-band view (2 or 3 bands side-by-side inside each metric column, exactly as in Mockup p.7!)
  const pills = zones
    .map((z) => {
      const val = beh.zones[z][metricKey];
      const text = isKpiFormatted ? formatKpi(val) : val;
      return `<span class="band-val ${z}" title="Fascia ${z}: ${text}">${text}</span>`;
    })
    .join("");
  return `<div class="multi-band-cell">${pills}</div>`;
}

function renderBehaviorsRows(data) {
  const tbody = document.getElementById("behaviors-tbody");
  const zones = data.active_zones;
  const list = data.behaviors || [];

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;">Nessun Behavior estratto per questa configurazione &gamma;. Seleziona un altro livello di astrazione.</td></tr>`;
    return;
  }

  const rowsHtml = list.map((b) => {
    const isSelected = b.behavior_idx === state.selectedBehaviorIdx;
    const isChecked = state.checkedBehaviorIndices.has(b.behavior_idx);
    const objChips = (b.objects_involved || [])
      .map((o) => `<span class="obj-chip">${o}</span>`)
      .join("");

    return `<tr class="${isSelected ? "selected-row" : ""}" data-bidx="${b.behavior_idx}">
      <td style="text-align:center;" class="chk-cell">
        <input type="checkbox" class="beh-compare-chk" data-bidx="${b.behavior_idx}" ${isChecked ? "checked" : ""} />
      </td>
      <td><span class="beh-id-badge">${b.id}</span></td>
      <td>
        <strong>${b.name}</strong>
        <span class="flow-preview">${b.short_flow}</span>
      </td>
      <td>${objChips || "-"}</td>
      <td class="metric-cell">${renderMetricCellForZones(b, "S", zones, false)}</td>
      <td class="metric-cell">${renderMetricCellForZones(b, "TC", zones, true)}</td>
      <td class="metric-cell">${renderMetricCellForZones(b, "TC_comp", zones, true)}</td>
      <td class="metric-cell">${renderMetricCellForZones(b, "improvement", zones, true)}</td>
      <td style="text-align:center;">
        <button class="btn btn-xs btn-primary btn-inspect-beh" data-bidx="${b.behavior_idx}">🔍 Rete &amp; Grafici</button>
      </td>
    </tr>`;
  });

  tbody.innerHTML = rowsHtml.join("");

  // Row click handler (loads single behavior inspection)
  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", (e) => {
      if (e.target.classList.contains("beh-compare-chk") || e.target.closest(".chk-cell")) {
        return;
      }
      const bIdx = Number(tr.dataset.bidx);
      state.selectedBehaviorIdx = bIdx;
      tbody.querySelectorAll("tr").forEach((r) => r.classList.remove("selected-row"));
      tr.classList.add("selected-row");
      loadBehaviorDetail(bIdx);
      if (e.target.classList.contains("btn-inspect-beh")) {
        document.getElementById("single-behavior-panel").scrollIntoView({ behavior: "smooth" });
      }
    });
  });

  // Checkbox handler for comparison
  tbody.querySelectorAll(".beh-compare-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      const bIdx = Number(chk.dataset.bidx);
      if (chk.checked) {
        state.checkedBehaviorIndices.add(bIdx);
      } else {
        state.checkedBehaviorIndices.delete(bIdx);
      }
      updateCompareButtonState();
    });
  });
}

function updateCompareButtonState() {
  const count = state.checkedBehaviorIndices.size;
  document.getElementById("compare-count").textContent = count;
  document.getElementById("btn-compare-selected").disabled = count < 2;
}

// ============================================================================
// PHASE 3.1: SINGLE BEHAVIOR INSPECTION (Mockup p.4: 4 KPIs + Scatter + Pie + Petri Net)
// ============================================================================
async function loadBehaviorDetail(behaviorIdx) {
  const params = buildFilterQueryParams();
  const res = await fetch(`/api/phase3/behavior/${state.cfgIdx}/${behaviorIdx}?${params.toString()}`);
  if (!res.ok) return;
  const data = await res.json();
  if (data.status !== "ok") return;

  state.lastDetailData = data;

  document.getElementById("detail-title").textContent = `${data.id} (${data.name}) — ${data.description.short_name}`;
  document.getElementById("detail-subtitle").textContent = `Classificazione: ${data.classification} | Livello Astrazione γ: ${data.description.abstraction_level}`;
  document.getElementById("det-lbl-id").textContent = data.id;

  const gs = data.global_stats;
  document.getElementById("det-kpi-support").textContent = `${gs.S} PE`;
  document.getElementById("det-kpi-support-pct").textContent = `${gs.support_pct}% del log totale`;
  document.getElementById("det-kpi-tc").textContent = formatKpi(gs.TC);
  document.getElementById("det-kpi-tc-comp").textContent = formatKpi(gs.TC_comp);

  const impEl = document.getElementById("det-kpi-imp");
  impEl.textContent = formatKpi(gs.improvement);
  impEl.className = "mini-kpi-val " + (gs.improvement > 0 ? "pos-imp" : gs.improvement < 0 ? "neg-imp" : "");
  document.getElementById("det-kpi-imp-tag").textContent =
    gs.improvement > 0
      ? "⚡ Velocizza il processo (TC < TC_comp)"
      : gs.improvement < 0
      ? "🐢 Rallenta il processo (Collo di bottiglia)"
      : "Impatto neutro";

  renderDetailScatterChart(data);
  renderDetailPieChart(data);
  renderDetailGraph(data);
  renderParametricSheet(data);
}

function renderDetailScatterChart(data) {
  const ctx = document.getElementById("detail-scatter-chart").getContext("2d");
  if (state.scatterChart) {
    state.scatterChart.destroy();
  }

  state.scatterChart = new Chart(ctx, {
    type: "scatter",
    data: {
      datasets: [
        {
          label: `Con ${data.id}`,
          data: data.scatter.with_behavior,
          backgroundColor: "rgba(37, 99, 235, 0.75)",
          pointRadius: 3.5,
        },
        {
          label: `Senza ${data.id}`,
          data: data.scatter.without_behavior,
          backgroundColor: "rgba(148, 163, 184, 0.45)",
          pointRadius: 2.5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "top", labels: { boxWidth: 10, font: { size: 10 } } },
        tooltip: {
          callbacks: {
            label: (ctxItem) => {
              const raw = ctxItem.raw;
              return `${raw.pe_id}: ${formatKpi(raw.y)} (Costo: ${formatKpi(raw.cost, "C")})`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: "Indice Process Execution (PE)", font: { size: 10 } },
          ticks: { font: { size: 9 } },
        },
        y: {
          title: { display: true, text: data.kpi.key, font: { size: 10 } },
          ticks: {
            font: { size: 9 },
            callback: (v) => formatKpi(v),
          },
        },
      },
    },
  });
}

function renderDetailPieChart(data) {
  const ctx = document.getElementById("detail-pie-chart").getContext("2d");
  if (state.pieChart) {
    state.pieChart.destroy();
  }

  const pz = data.pie_zones;
  state.pieChart = new Chart(ctx, {
    type: "pie",
    data: {
      labels: [
        `TC sotto media (${pz.low.pct}% — ${pz.low.count} PE)`,
        `TC in media (${pz.mid.pct}% — ${pz.mid.count} PE)`,
        `TC sopra media (${pz.high.pct}% — ${pz.high.count} PE)`,
      ],
      datasets: [
        {
          data: [pz.low.count, pz.mid.count, pz.high.count],
          backgroundColor: ["#22c55e", "#eab308", "#ef4444"],
          borderColor: ["#16a34a", "#ca8a04", "#dc2626"],
          borderWidth: 1.5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "right",
          labels: { boxWidth: 12, font: { size: 10.5 } },
        },
      },
    },
  });
}

function buildCytoscapeStylesheet(mode, highlightShared = [], highlightExclusive = []) {
  const sharedSet = new Set(highlightShared);
  const exclSet = new Set(highlightExclusive);

  return [
    {
      selector: "node",
      style: {
        label: "data(label)",
        "text-valign": "center",
        "text-halign": "center",
        "font-size": "11px",
        "font-weight": "700",
        "text-wrap": "wrap",
        "text-max-width": "140px",
        color: "#0f172a",
      },
    },
    // Petri Net Transition (Activity rectangle)
    {
      selector: 'node[node_type = "transition"], node[node_type = "activity"]',
      style: {
        shape: "round-rectangle",
        width: "label",
        height: "label",
        padding: "10px",
        "background-color": (ele) => {
          const act = ele.data("activity") || ele.data("label");
          if (exclSet.has(act)) return "#fef3c7";
          if (sharedSet.has(act)) return "#dcfce7";
          return "#eff6ff";
        },
        "border-width": 2,
        "border-color": (ele) => {
          const act = ele.data("activity") || ele.data("label");
          if (exclSet.has(act)) return "#d97706";
          if (sharedSet.has(act)) return "#16a34a";
          return "#1d4ed8";
        },
      },
    },
    // Petri Net Place (Circle colored by Object Type)
    {
      selector: 'node[node_type = "place"], node[node_type = "place_start"], node[node_type = "place_end"]',
      style: {
        shape: "ellipse",
        width: 34,
        height: 34,
        "font-size": "9.5px",
        "text-valign": "bottom",
        "text-margin-y": 4,
        "background-color": (ele) => getObjectColor(ele.data("object_type")).bg,
        "border-width": (ele) => (ele.data("node_type") === "place" ? 2 : 2.5),
        "border-style": (ele) => (ele.data("node_type") === "place" ? "solid" : "dashed"),
        "border-color": (ele) => getObjectColor(ele.data("object_type")).border,
      },
    },
    {
      selector: "edge",
      style: {
        "curve-style": "bezier",
        "target-arrow-shape": "triangle",
        "arrow-scale": 0.9,
        label: "data(label)",
        "font-size": "9.5px",
        "font-weight": "700",
        color: "#334155",
        "text-background-color": "#ffffff",
        "text-background-opacity": 0.85,
        "text-background-padding": "2px",
        width: (ele) => (ele.data("variable_arc") || (ele.data("cardinality") || "").includes("*") ? 3.2 : 1.8),
        "line-color": (ele) => getObjectColor(ele.data("object_type")).border,
        "target-arrow-color": (ele) => getObjectColor(ele.data("object_type")).border,
      },
    },
  ];
}

function renderCytoscapeInstance(container, graphData, mode, sharedActs = [], exclActs = []) {
  const elements = [...(graphData.nodes || []), ...(graphData.edges || [])];
  const cy = cytoscape({
    container,
    elements,
    style: buildCytoscapeStylesheet(mode, sharedActs, exclActs),
    layout: {
      name: window.cytoscapeDagre ? "dagre" : "breadthfirst",
      rankDir: "LR",
      nodeSep: 40,
      rankSep: 55,
      padding: 24,
    },
    wheelSensitivity: 0.25,
  });
  return cy;
}

function renderDetailGraph(data) {
  const container = document.getElementById("detail-cy");
  if (state.detailCy) {
    state.detailCy.destroy();
  }
  const graphData = state.detailGraphMode === "ocpn" ? data.ocpn : data.dag;
  state.detailCy = renderCytoscapeInstance(container, graphData, state.detailGraphMode);
}

function renderParametricSheet(data) {
  const sheet = document.getElementById("detail-parametric-sheet");
  const desc = data.description;
  const gs = data.global_stats;

  const seqText = desc.activity_sequence.join(" ➔ ") || "-";
  const loopText =
    desc.has_cycle || desc.repeated_activities.length > 0
      ? `⚠️ Rilevata ripetizione/loop su: ${desc.repeated_activities.join(", ") || "ciclo nel grafo"}`
      : "Nessuna rilavorazione / Flusso lineare aciclico";

  const objList = desc.objects_involved
    .map((o) => `<strong>${o.type}</strong> [${o.cardinalities.join(", ")}]`)
    .join(", ");

  const relList = desc.edge_relations
    .slice(0, 5)
    .map((r) => `${r.from_activity} ➔ ${r.to_activity} (<em>${r.object_type}: ${r.cardinality}</em>)`)
    .join(" | ");

  sheet.innerHTML = `
    <div class="sheet-block">
      <h4>1. Profilo Statistico (${data.id})</h4>
      <ul>
        <li>• <strong>Frequenza Assoluta:</strong> ${gs.S} Process Executions rilevate</li>
        <li>• <strong>Quota sul Totale:</strong> ${gs.support_pct}% sul volume complessivo</li>
        <li>• <strong>Classificazione:</strong> ${data.classification}</li>
      </ul>
    </div>
    <div class="sheet-block">
      <h4>2. Flusso delle Attività (Topologia)</h4>
      <ul>
        <li>• <strong>Sequenza Attività:</strong> ${seqText}</li>
        <li>• <strong>Rilavorazioni / Loop:</strong> ${loopText}</li>
      </ul>
    </div>
    <div class="sheet-block">
      <h4>3. Entità Coinvolte &amp; Cardinalità</h4>
      <ul>
        <li>• <strong>Classi di Oggetto:</strong> ${objList || "-"}</li>
        <li>• <strong>Relazioni / Archi:</strong> ${relList || "-"}</li>
      </ul>
    </div>
    <div class="sheet-block">
      <h4>4. Livello di Astrazione Attivo (&gamma;)</h4>
      <ul>
        <li>• <strong>Funzione &gamma;:</strong> ${desc.abstraction_level}</li>
        <li>• <strong>Dimensione Sotto-Grafo:</strong> ${desc.n_activities} attività, ${desc.n_flows} flussi oggetto</li>
      </ul>
    </div>
  `;
}

// ============================================================================
// PHASE 3.2: SIDE-BY-SIDE BEHAVIOR COMPARISON (Mockup p.5 "Confronta Behaviors")
// ============================================================================
async function runBehaviorComparison() {
  const ids = Array.from(state.checkedBehaviorIndices);
  if (ids.length < 2) return;

  const params = buildFilterQueryParams();
  params.set("ids", ids.join(","));

  const res = await fetch(`/api/phase3/compare?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const panel = document.getElementById("compare-behaviors-panel");
  panel.classList.remove("hidden");

  const ov = data.overlap;
  document.getElementById("compare-overlap-banner").innerHTML = `
    <div>
      <strong>Analisi Sovrapposizione Strutturale &amp; Esecuzioni:</strong>
      Attività condivise (in verde): <strong>${ov.shared_activities.join(", ") || "Nessuna"}</strong>
    </div>
    <div>
      Co-occorrenza nelle stesse PE: <strong>${ov.pe_co_occurrence_count} PE</strong>
      (Indice di Jaccard: <strong>${ov.pe_jaccard_pct}%</strong> su ${ov.pe_union_count} PE totali coinvolte)
    </div>
  `;

  // Destroy previous compare cytoscape instances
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
          <span class="muted-text">S = ${item.global_stats.S} (${item.global_stats.support_pct}%) | TC = ${formatKpi(item.global_stats.TC)}</span>
        </div>
        <div class="compare-cy-box" id="compare-cy-${idx}"></div>
        <div class="compare-item-meta">
          <div><strong>Attività Esclusive (in giallo):</strong> ${item.comparison_highlights.exclusive_activities.join(", ") || "Nessuna (sotto-insieme)"}</div>
          <div><strong>Ripartizione Fasce PE:</strong>
            <span class="band-val low">Sotto media: ${item.pie_zones.low.pct}% (${item.pie_zones.low.count})</span>
            <span class="band-val mid">In media: ${item.pie_zones.mid.pct}% (${item.pie_zones.mid.count})</span>
            <span class="band-val high">Sopra media: ${item.pie_zones.high.pct}% (${item.pie_zones.high.count})</span>
          </div>
          <div><strong>Impatto (TC<sub>comp</sub> - TC):</strong>
            <span class="${item.global_stats.improvement >= 0 ? "pos-imp" : "neg-imp"}">${formatKpi(item.global_stats.improvement)}</span>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  data.items.forEach((item, idx) => {
    const box = document.getElementById(`compare-cy-${idx}`);
    const graphData = state.detailGraphMode === "ocpn" ? item.ocpn : item.dag;
    const cy = renderCytoscapeInstance(
      box,
      graphData,
      state.detailGraphMode,
      item.comparison_highlights.shared_activities,
      item.comparison_highlights.exclusive_activities
    );
    state.compareCyList.push(cy);
  });

  panel.scrollIntoView({ behavior: "smooth" });
}

// ============================================================================
// UI EVENT BINDINGS
// ============================================================================
function toggleZoneSelection(zoneKey) {
  const idx = state.activeZones.indexOf(zoneKey);
  if (idx >= 0) {
    if (state.activeZones.length > 1) {
      state.activeZones.splice(idx, 1);
    }
  } else {
    state.activeZones.push(zoneKey);
  }
  const order = ["low", "mid", "high"];
  state.activeZones.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  syncZonePillsUI();
  state.peOffset = 0;
  refreshAllViews();
}

function syncZonePillsUI() {
  ["low", "mid", "high"].forEach((z) => {
    const pill = document.getElementById(`pill-zone-${z}`);
    if (state.activeZones.includes(z)) {
      pill.classList.add("active");
    } else {
      pill.classList.remove("active");
    }
  });
}

function bindUIEvents() {
  // Phase navigation tabs (switch between integrated view and focused views)
  document.querySelectorAll(".phase-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".phase-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const view = tab.dataset.view;
      const s1 = document.getElementById("section-phase1");
      const s2 = document.getElementById("section-phase2");
      const s3 = document.getElementById("section-phase3");

      if (view === "view-integrated") {
        s1.classList.remove("hidden");
        s2.classList.remove("hidden");
        s3.classList.remove("hidden");
      } else if (view === "view-behaviors-only") {
        s1.classList.add("hidden");
        s2.classList.remove("hidden");
        s3.classList.remove("hidden");
      } else if (view === "view-diagnostics") {
        s1.classList.add("hidden");
        s2.classList.add("hidden");
        s3.classList.remove("hidden");
        if (state.detailCy) state.detailCy.resize();
      }
    });
  });

  // Global topbar selectors
  document.getElementById("select-cfg").addEventListener("change", (e) => {
    state.cfgIdx = Number(e.target.value);
    state.selectedBehaviorIdx = 0;
    state.checkedBehaviorIndices.clear();
    updateCompareButtonState();
    state.peOffset = 0;
    refreshAllViews();
  });

  document.getElementById("select-kpi").addEventListener("change", (e) => {
    state.kpiKey = e.target.value;
    refreshAllViews();
  });

  document.getElementById("select-unit-fmt").addEventListener("change", (e) => {
    state.unitFmt = e.target.value;
    refreshAllViews();
  });

  // Filter controls
  document.getElementById("filter-method").addEventListener("change", (e) => {
    state.filterMethod = e.target.value;
    document.getElementById("threshold-pct-wrap").classList.toggle("hidden", state.filterMethod !== "quantile");
    document.getElementById("threshold-sigma-wrap").classList.toggle("hidden", state.filterMethod !== "sigma");
    refreshAllViews();
  });

  document.getElementById("btn-apply-threshold").addEventListener("click", () => {
    state.thresholdPct = Number(document.getElementById("input-threshold-pct").value) || 5.0;
    state.kSigma = Number(document.getElementById("input-k-sigma").value) || 1.5;
    state.peOffset = 0;
    refreshAllViews();
  });

  document.getElementById("input-threshold-pct").addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("btn-apply-threshold").click();
  });

  // Zone pills
  ["low", "mid", "high"].forEach((z) => {
    document.getElementById(`pill-zone-${z}`).addEventListener("click", () => toggleZoneSelection(z));
  });

  document.getElementById("btn-select-all-zones").addEventListener("click", () => {
    state.activeZones = ["low", "mid", "high"];
    syncZonePillsUI();
    refreshAllViews();
  });

  // Situation Table controls
  let searchTimer = null;
  document.getElementById("pe-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.peSearch = e.target.value;
      state.peOffset = 0;
      loadSituationTable();
    }, 220);
  });

  document.getElementById("pe-sort-by").addEventListener("change", (e) => {
    state.peSortBy = e.target.value;
    state.peOffset = 0;
    loadSituationTable();
  });

  document.getElementById("pe-sort-dir").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    state.peSortDir = state.peSortDir === "asc" ? "desc" : "asc";
    btn.textContent = state.peSortDir === "asc" ? "▲ Asc" : "▼ Desc";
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

  document.getElementById("btn-focus-filter").addEventListener("click", () => {
    document.getElementById("gaussian-chart").scrollIntoView({ behavior: "smooth" });
  });

  // Behaviors Table controls
  document.getElementById("beh-sort-by").addEventListener("change", (e) => {
    state.behSortBy = e.target.value;
    loadBehaviorsTable();
  });

  document.getElementById("beh-sort-zone").addEventListener("change", (e) => {
    state.behSortZone = e.target.value;
    loadBehaviorsTable();
  });

  document.getElementById("beh-sort-dir").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    state.behSortDir = state.behSortDir === "desc" ? "asc" : "desc";
    btn.textContent = state.behSortDir === "desc" ? "▼ Desc" : "▲ Asc";
    loadBehaviorsTable();
  });

  document.getElementById("chk-select-all-beh").addEventListener("change", (e) => {
    const list = state.behaviorsData?.behaviors || [];
    state.checkedBehaviorIndices.clear();
    if (e.target.checked) {
      list.slice(0, 2).forEach((b) => state.checkedBehaviorIndices.add(b.behavior_idx));
    }
    updateCompareButtonState();
    renderBehaviorsRows(state.behaviorsData);
  });

  document.getElementById("btn-compare-selected").addEventListener("click", () => {
    runBehaviorComparison();
  });

  document.getElementById("btn-close-compare").addEventListener("click", () => {
    document.getElementById("compare-behaviors-panel").classList.add("hidden");
  });

  // Detail Graph mode toggle (OCPN vs DAG)
  document.getElementById("btn-mode-ocpn").addEventListener("click", () => {
    state.detailGraphMode = "ocpn";
    document.getElementById("btn-mode-ocpn").classList.add("active");
    document.getElementById("btn-mode-dag").classList.remove("active");
    if (state.lastDetailData) renderDetailGraph(state.lastDetailData);
    if (!document.getElementById("compare-behaviors-panel").classList.contains("hidden")) {
      runBehaviorComparison();
    }
  });

  document.getElementById("btn-mode-dag").addEventListener("click", () => {
    state.detailGraphMode = "dag";
    document.getElementById("btn-mode-dag").classList.add("active");
    document.getElementById("btn-mode-ocpn").classList.remove("active");
    if (state.lastDetailData) renderDetailGraph(state.lastDetailData);
    if (!document.getElementById("compare-behaviors-panel").classList.contains("hidden")) {
      runBehaviorComparison();
    }
  });

  document.getElementById("btn-fit-graph").addEventListener("click", () => {
    if (state.detailCy) state.detailCy.fit(undefined, 24);
  });

  // Data Loader Modal
  const modal = document.getElementById("loader-modal");
  document.getElementById("btn-open-loader").addEventListener("click", () => modal.classList.remove("hidden"));
  document.getElementById("btn-close-modal").addEventListener("click", () => modal.classList.add("hidden"));

  document.getElementById("btn-load-folder").addEventListener("click", async () => {
    const folder = document.getElementById("input-folder-path").value.trim();
    const msgEl = document.getElementById("loader-status-msg");
    msgEl.textContent = "Caricamento cartella in corso...";
    const res = await fetch("/api/reload-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder }),
    });
    const out = await res.json();
    if (out.status === "ok") {
      msgEl.style.color = "#15803d";
      msgEl.textContent = `✅ Cartella caricata con successo: ${out.data_dir}`;
      await loadMetadata();
      await refreshAllViews();
      setTimeout(() => modal.classList.add("hidden"), 700);
    } else {
      msgEl.style.color = "#b91c1c";
      msgEl.textContent = `❌ Errore: ${out.message}`;
    }
  });

  document.getElementById("btn-upload-files").addEventListener("click", async () => {
    const input = document.getElementById("input-upload-files");
    const msgEl = document.getElementById("loader-status-msg");
    if (!input.files.length) {
      msgEl.style.color = "#b91c1c";
      msgEl.textContent = "Seleziona almeno il file .pkl (e opzionalmente .csv e .sqlite).";
      return;
    }
    const fd = new FormData();
    Array.from(input.files).forEach((f) => fd.append("files", f));
    msgEl.style.color = "#1e293b";
    msgEl.textContent = "Upload e indicizzazione file in corso...";
    const res = await fetch("/api/upload-bundle", { method: "POST", body: fd });
    const out = await res.json();
    if (out.status === "ok") {
      msgEl.style.color = "#15803d";
      msgEl.textContent = "✅ File caricati con successo!";
      await loadMetadata();
      await refreshAllViews();
      setTimeout(() => modal.classList.add("hidden"), 700);
    } else {
      msgEl.style.color = "#b91c1c";
      msgEl.textContent = `❌ Errore: ${out.message}`;
    }
  });
}

document.addEventListener("DOMContentLoaded", initApp);
