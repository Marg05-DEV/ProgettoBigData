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
  p2TableMode: "visual", // 'visual' (bars) | 'numeric' (pills per zone)

  // Detail & Comparison state
  selectedBehaviorIdx: 0,
  detailGraphMode: "ocpn", // 'ocpn' | 'dag'
  lastDetailData: null,
  checkedBehaviorIndices: new Set(),

  // Chart & Cytoscape instances
  gaussianChart: null,
  p2ImpactChart: null,
  p2SupportChart: null,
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

  // Populate KPI selector (in topbar, inside "Filtra PE" chart card, and on Page 3 detail)
  const selKpi = document.getElementById("select-kpi");
  const filterKpiSel = document.getElementById("filter-kpi-select");
  const detailKpiSel = document.getElementById("select-detail-kpi");
  selKpi.innerHTML = "";
  if (filterKpiSel) filterKpiSel.innerHTML = "";
  if (detailKpiSel) detailKpiSel.innerHTML = "";

  data.kpis.forEach((k) => {
    const opt = document.createElement("option");
    opt.value = k.key;
    opt.textContent = k.label;
    selKpi.appendChild(opt);

    if (filterKpiSel) {
      const opt2 = document.createElement("option");
      opt2.value = k.key;
      opt2.textContent = `Filtra per ${k.short_label} — ${k.label}`;
      filterKpiSel.appendChild(opt2);
    }

    if (detailKpiSel) {
      const opt3 = document.createElement("option");
      opt3.value = k.key;
      opt3.textContent = `${k.short_label} — ${k.label}`;
      detailKpiSel.appendChild(opt3);
    }
  });
  state.kpiKey = data.primary_kpi || "TC";
  selKpi.value = state.kpiKey;
  if (filterKpiSel) filterKpiSel.value = state.kpiKey;
  if (detailKpiSel) detailKpiSel.value = state.kpiKey;
}

async function refreshAllViews() {
  await Promise.all([
    loadDistributionAndZones(),
    loadSituationTable(),
    loadBehaviorsTable(),
  ]);
  await loadBehaviorDetail(state.selectedBehaviorIdx);
  const navSelect = document.getElementById("nav-page-select");
  if (navSelect && navSelect.value === "page-4" && state.checkedBehaviorIndices.size >= 2) {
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
  const kpiShort = data.kpi?.short_label || state.kpiKey;
  const isBinary = Boolean(part.is_binary);

  document.getElementById("threshold-pct-wrap")?.classList.toggle("hidden", isBinary);
  document.getElementById("binary-kpi-notice")?.classList.toggle("hidden", !isBinary);
  document.getElementById("pill-zone-mid")?.classList.toggle("hidden", isBinary);

  const halfTail = (part.threshold_pct / 2).toFixed(1);
  const midPct = (100 - part.threshold_pct).toFixed(1);
  document.getElementById("tail-split-hint").textContent = `(${halfTail}% sx | ${midPct}% in media | ${halfTail}% dx)`;

  document.getElementById("lbl-left-pct").textContent = isBinary ? "Valore 0" : `${halfTail}%`;
  document.getElementById("lbl-right-pct").textContent = isBinary ? "Valore 1" : `${halfTail}%`;
  document.getElementById("lbl-kpi-mean-title").textContent = `${kpiShort} medio`;

  document.getElementById("lbl-low-cut").textContent = formatKpi(part.low_cut);
  document.getElementById("lbl-mean-val").textContent = formatKpi(part.mean);
  document.getElementById("lbl-high-cut").textContent = formatKpi(part.high_cut);

  // Update zone pills titles & metadata dynamically based on selected KPI
  const zLow = part.zones.low;
  const zMid = part.zones.mid;
  const zHigh = part.zones.high;

  document.getElementById("pill-low-title").textContent = isBinary ? `${kpiShort} = 0 (Assente)` : `${kpiShort} sotto media`;
  document.getElementById("pill-mid-title").textContent = `${kpiShort} in media`;
  document.getElementById("pill-high-title").textContent = isBinary ? `${kpiShort} = 1 (Presente)` : `${kpiShort} sopra media`;

  document.getElementById("pill-low-meta").textContent = `${zLow.count} PE (${zLow.pct}%)`;
  document.getElementById("pill-mid-meta").textContent = `${zMid.count} PE (${zMid.pct}%)`;
  document.getElementById("pill-high-meta").textContent = `${zHigh.count} PE (${zHigh.pct}%)`;

  renderGaussianChart(part, kpiShort, isBinary);
}

function renderGaussianChart(part, kpiShort = "TC", isBinary = false) {
  const ctx = document.getElementById("gaussian-chart").getContext("2d");
  const bins = part.distribution_bins || [];

  const labels = bins.map((b) => (isBinary ? (b.center === 0 ? "0 (No)" : "1 (Sì)") : formatKpi(b.center)));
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

  // Plugin to draw vertical dashed lines for Low Cut, Mean, and High Cut (matching Mockup p.6)
  const verticalLinesPlugin = {
    id: "verticalCutLines",
    afterDraw(chart) {
      if (isBinary || bins.length < 3) return;
      const { ctx: c, chartArea, scales } = chart;
      const xAxis = scales.x;
      if (!xAxis) return;

      function findBinPosition(targetVal) {
        for (let i = 0; i < bins.length; i++) {
          if (targetVal >= bins[i].start && targetVal <= bins[i].end) {
            return xAxis.getPixelForValue(i);
          }
        }
        return null;
      }

      const lines = [
        { val: part.low_cut, color: "#16a34a", label: `${(part.threshold_pct / 2).toFixed(1)}%` },
        { val: part.mean, color: "#0f172a", label: `${kpiShort} medio` },
        { val: part.high_cut, color: "#dc2626", label: `${(part.threshold_pct / 2).toFixed(1)}%` },
      ];

      lines.forEach((ln) => {
        const xPos = findBinPosition(ln.val);
        if (xPos === null) return;
        c.save();
        c.beginPath();
        c.setLineDash([5, 4]);
        c.lineWidth = 1.8;
        c.strokeStyle = ln.color;
        c.moveTo(xPos, chartArea.top);
        c.lineTo(xPos, chartArea.bottom);
        c.stroke();

        c.fillStyle = ln.color;
        c.font = "bold 10px Inter, sans-serif";
        c.textAlign = "center";
        c.fillText(ln.label, xPos, chartArea.top + 10);
        c.restore();
      });
    },
  };

  if (state.gaussianChart) {
    state.gaussianChart.destroy();
  }

  const datasets = [];
  if (!isBinary) {
    datasets.push({
      type: "line",
      label: `Curva di Densità (${kpiShort})`,
      data: gaussData,
      borderColor: "#1e293b",
      borderWidth: 2.2,
      pointRadius: 0,
      tension: 0.4,
      fill: false,
      order: 1,
    });
  }
  datasets.push({
    type: "bar",
    label: "Process Executions (PE)",
    data: barData,
    backgroundColor: barColors,
    borderColor: barBorders,
    borderWidth: 1,
    barPercentage: isBinary ? 0.45 : 1.0,
    categoryPercentage: isBinary ? 0.6 : 0.96,
    order: 2,
  });

  state.gaussianChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets,
    },
    plugins: [verticalLinesPlugin],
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
      switchToPage("page-3");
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
// PHASE 2: BEHAVIORS PROFILING & EXECUTIVE VISUAL DASHBOARD (Charts + Visual Bars)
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
  renderP2ExecutiveDashboard(data);
  renderBehaviorsRows(data);
}

function renderActiveZoneBadges(zones) {
  const container = document.getElementById("behaviors-active-badges");
  const kpiShort = state.kpiKey || "TC";
  const labels = {
    low: `${kpiShort} sotto media (Fast)`,
    mid: `${kpiShort} in media (Mainstream)`,
    high: `${kpiShort} sopra media (Slow)`,
  };
  container.innerHTML = ["low", "mid", "high"]
    .map((z) => {
      const isActive = zones.includes(z);
      const opacityStyle = isActive ? "opacity:1;cursor:pointer;" : "opacity:0.38;cursor:pointer;filter:grayscale(40%);";
      return `<button type="button" class="zone-badge ${z}" data-zone="${z}" style="${opacityStyle}" title="Clicca per attivare/disattivare la fascia ${labels[z]}">
        <span class="zone-tag-dot dot-${z}"></span>${labels[z]} ${isActive ? "✓" : ""}
      </button>`;
    })
    .join("");

  container.querySelectorAll(".zone-badge").forEach((btn) => {
    btn.addEventListener("click", () => toggleZoneSelection(btn.dataset.zone));
  });

  // Also update left sidebar active zones summary
  const sideZones = document.getElementById("sidebar-zones-summary");
  if (sideZones) {
    const shortLabels = { low: "Sotto media", mid: "In media", high: "Sopra media" };
    sideZones.innerHTML = zones
      .map((z) => `<span class="band-val ${z}">${shortLabels[z]}</span>`)
      .join("");
  }
}

function renderP2ExecutiveDashboard(data) {
  const zones = data.active_zones || ["low", "mid", "high"];
  const zSummaries = data.summaries?.zones || {};
  const globalSum = data.summaries?.global || { n_pe: 1, pe_kpi_mean: 1, behavioral_density: 1 };
  const kpiShort = data.kpi?.short_label || state.kpiKey || "TC";

  // 1. Render Visual Zone Cards with Progress Bars
  const cardsGrid = document.getElementById("p2-zone-cards-grid");
  if (cardsGrid) {
    const zoneMeta = {
      low: { title: `${kpiShort} Sotto Media (Fast)`, icon: "🟢", badgeCls: "low" },
      mid: { title: `${kpiShort} In Media (Mainstream)`, icon: "🟡", badgeCls: "mid" },
      high: { title: `${kpiShort} Sopra Media (Slow)`, icon: "🔴", badgeCls: "high" },
    };

    const maxKpiMean = Math.max(
      1,
      ...["low", "mid", "high"].map((zk) => zSummaries[zk]?.pe_kpi_mean || 0)
    );
    const maxDensity = Math.max(
      1,
      ...["low", "mid", "high"].map((zk) => zSummaries[zk]?.behavioral_density || 0)
    );

    cardsGrid.innerHTML = zones
      .map((zk) => {
        const s = zSummaries[zk];
        if (!s) return "";
        const zm = zoneMeta[zk];
        const pePct = globalSum.n_pe > 0 ? ((100 * s.n_pe) / globalSum.n_pe).toFixed(1) : "0.0";
        const activePct = s.n_behaviors_total > 0 ? Math.round((100 * s.n_behaviors_active) / s.n_behaviors_total) : 0;
        const kpiBarPct = Math.min(100, Math.max(6, Math.round((100 * s.pe_kpi_mean) / maxKpiMean)));
        const densBarPct = Math.min(100, Math.max(6, Math.round((100 * s.behavioral_density) / maxDensity)));

        return `
          <div class="p2-zone-card ${zk}">
            <div class="p2-zcard-top">
              <div class="p2-zcard-title">${zm.icon} ${zm.title}</div>
              <span class="band-val ${zk} p2-zcard-badge">${s.n_pe} PE (${pePct}%)</span>
            </div>

            <div class="p2-zcard-metrics">
              <div class="p2-zmetric-item">
                <span class="p2-zmetric-lbl">${kpiShort} Medio PE</span>
                <span class="p2-zmetric-val">${formatKpi(s.pe_kpi_mean)}</span>
              </div>
              <div class="p2-zmetric-item">
                <span class="p2-zmetric-lbl">Costo Medio</span>
                <span class="p2-zmetric-val">${formatKpi(s.pe_cost_mean, "C")}</span>
              </div>
              <div class="p2-zmetric-item">
                <span class="p2-zmetric-lbl">Behaviors Attivi</span>
                <span class="p2-zmetric-val">${s.active_label}</span>
              </div>
            </div>

            <div class="p2-zcard-bars">
              <div class="p2-bar-row">
                <div class="p2-bar-label-line">
                  <span>Livello ${kpiShort} rispetto al picco</span>
                  <strong>${formatKpi(s.pe_kpi_mean)}</strong>
                </div>
                <div class="p2-progress-track">
                  <div class="p2-progress-fill ${zk}" style="width: ${kpiBarPct}%;"></div>
                </div>
              </div>

              <div class="p2-bar-row">
                <div class="p2-bar-label-line">
                  <span>Complessità (Densità Behaviors / PE)</span>
                  <strong>${s.behavioral_density} B/PE (${activePct}% attivi)</strong>
                </div>
                <div class="p2-progress-track">
                  <div class="p2-progress-fill ${zk}" style="width: ${densBarPct}%;"></div>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // 2. Render Executive Chart A: Diverging Impact Chart (Bottlenecks vs Accelerators)
  renderP2ImpactChart(data);

  // 3. Render Executive Chart B: Stacked Zone Support Chart
  renderP2SupportChart(data);
}

function renderP2ImpactChart(data) {
  const canvas = document.getElementById("p2-impact-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (state.p2ImpactChart) {
    state.p2ImpactChart.destroy();
  }

  const kpiShort = data.kpi?.short_label || state.kpiKey || "TC";
  const titleEl = document.getElementById("p2-impact-chart-title");
  if (titleEl) {
    titleEl.textContent = `🚨 Top Colli di Bottiglia vs ⚡ Acceleratori (Impatto su ${kpiShort})`;
  }

  const behs = (data.behaviors || []).filter((b) => b.selected.S > 0);
  // Sort by improvement ascending (most negative = biggest bottlenecks first, most positive = fastest accelerators last)
  const sortedByImp = [...behs].sort((a, b) => a.selected.improvement - b.selected.improvement);

  let selectedForChart = [];
  if (sortedByImp.length <= 10) {
    selectedForChart = sortedByImp;
  } else {
    const worst5 = sortedByImp.slice(0, 5);
    const best5 = sortedByImp.slice(-5);
    selectedForChart = [...worst5, ...best5];
  }

  const labels = selectedForChart.map((b) => `${b.id}: ${b.short_flow.slice(0, 28)}`);
  const values = selectedForChart.map((b) => b.selected.improvement);
  const bgColors = values.map((v) => (v < 0 ? "rgba(239, 68, 68, 0.82)" : "rgba(34, 197, 94, 0.82)"));
  const borderColors = values.map((v) => (v < 0 ? "#dc2626" : "#16a34a"));

  state.p2ImpactChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: `Impatto (${kpiShort}_comp - ${kpiShort})`,
          data: values,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1.5,
          borderRadius: 4,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      onClick: (_evt, elements) => {
        if (!elements || !elements.length) return;
        const idx = elements[0].index;
        const targetBeh = selectedForChart[idx];
        if (targetBeh) {
          state.selectedBehaviorIdx = targetBeh.behavior_idx;
          loadBehaviorDetail(targetBeh.behavior_idx);
          switchToPage("page-3");
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => {
              const b = selectedForChart[items[0].dataIndex];
              return `${b.id} — ${b.short_flow}`;
            },
            label: (item) => {
              const b = selectedForChart[item.dataIndex];
              const imp = b.selected.improvement;
              const tag = imp < 0 ? "🐢 Rallenta / Aumenta di" : "⚡ Velocizza / Riduce di";
              return `${tag}: ${formatKpi(Math.abs(imp))} (Con ${b.id}: ${formatKpi(b.selected.TC)} | Senza: ${formatKpi(b.selected.TC_comp)})`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: "#e2e8f0" },
          ticks: {
            font: { size: 10 },
            callback: (v) => formatKpi(v),
          },
        },
        y: {
          ticks: { font: { size: 10.5, weight: "bold" } },
          grid: { display: false },
        },
      },
    },
  });
}

function renderP2SupportChart(data) {
  const canvas = document.getElementById("p2-support-chart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (state.p2SupportChart) {
    state.p2SupportChart.destroy();
  }

  const zones = data.active_zones || ["low", "mid", "high"];
  const topBehs = (data.behaviors || []).slice(0, 12);

  const labels = topBehs.map((b) => b.id);
  const datasets = [];

  if (zones.includes("low")) {
    datasets.push({
      label: "Sotto media (Fast)",
      data: topBehs.map((b) => b.zones.low.S),
      backgroundColor: "rgba(34, 197, 94, 0.85)",
      borderColor: "#16a34a",
      borderWidth: 1,
    });
  }
  if (zones.includes("mid")) {
    datasets.push({
      label: "In media (Mainstream)",
      data: topBehs.map((b) => b.zones.mid.S),
      backgroundColor: "rgba(234, 179, 8, 0.85)",
      borderColor: "#ca8a04",
      borderWidth: 1,
    });
  }
  if (zones.includes("high")) {
    datasets.push({
      label: "Sopra media (Slow)",
      data: topBehs.map((b) => b.zones.high.S),
      backgroundColor: "rgba(239, 68, 68, 0.85)",
      borderColor: "#dc2626",
      borderWidth: 1,
    });
  }

  state.p2SupportChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      onClick: (_evt, elements) => {
        if (!elements || !elements.length) return;
        const idx = elements[0].index;
        const targetBeh = topBehs[idx];
        if (targetBeh) {
          state.selectedBehaviorIdx = targetBeh.behavior_idx;
          loadBehaviorDetail(targetBeh.behavior_idx);
          switchToPage("page-3");
        }
      },
      plugins: {
        legend: { position: "top", labels: { boxWidth: 11, font: { size: 10.5 } } },
        tooltip: {
          callbacks: {
            title: (items) => {
              const b = topBehs[items[0].dataIndex];
              return `${b.id} — ${b.short_flow}`;
            },
          },
        },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { font: { size: 11, weight: "bold" } } },
        y: {
          stacked: true,
          beginAtZero: true,
          title: { display: true, text: "N° Process Executions (Supporto S)", font: { size: 10.5 } },
          ticks: { font: { size: 10 } },
        },
      },
    },
  });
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

  const pills = zones
    .map((z) => {
      const val = beh.zones[z][metricKey];
      const text = isKpiFormatted ? formatKpi(val) : val;
      return `<span class="band-val ${z}" title="Fascia ${z}: ${text}">${text}</span>`;
    })
    .join("");
  return `<div class="multi-band-cell">${pills}</div>`;
}

function renderVisualSupportCell(beh, zones) {
  const sLow = zones.includes("low") ? beh.zones.low.S : 0;
  const sMid = zones.includes("mid") ? beh.zones.mid.S : 0;
  const sHigh = zones.includes("high") ? beh.zones.high.S : 0;
  const sTot = sLow + sMid + sHigh;
  const pctLow = sTot > 0 ? ((100 * sLow) / sTot).toFixed(1) : 0;
  const pctMid = sTot > 0 ? ((100 * sMid) / sTot).toFixed(1) : 0;
  const pctHigh = sTot > 0 ? ((100 * sHigh) / sTot).toFixed(1) : 0;

  return `
    <div class="table-support-visual" title="Sotto media: ${sLow} PE | In media: ${sMid} PE | Sopra media: ${sHigh} PE">
      <div class="table-support-top">
        <strong>${sTot} PE</strong>
        <span class="muted-text">${beh.selected.support_pct}%</span>
      </div>
      <div class="stacked-bar-mini">
        <div class="stacked-seg-low" style="width:${pctLow}%"></div>
        <div class="stacked-seg-mid" style="width:${pctMid}%"></div>
        <div class="stacked-seg-high" style="width:${pctHigh}%"></div>
      </div>
    </div>
  `;
}

function renderVisualImpactCell(beh, maxAbsImp) {
  const imp = beh.selected.improvement;
  const pctWidth = maxAbsImp > 0 ? Math.min(100, Math.max(6, Math.round((100 * Math.abs(imp)) / maxAbsImp))) : 0;
  const isFast = imp > 0;
  const isSlow = imp < 0;
  const label = isFast
    ? `⚡ +${formatKpi(imp)}`
    : isSlow
    ? `🐢 ${formatKpi(imp)}`
    : "Neutro";
  const cls = isFast ? "pos-imp" : isSlow ? "neg-imp" : "muted-text";

  return `
    <div class="impact-bar-cell">
      <div class="impact-bar-header">
        <span class="${cls}">${label}</span>
        <small class="muted-text">${isFast ? "Velocizza" : isSlow ? "Rallenta" : ""}</small>
      </div>
      <div class="impact-track">
        <div class="${isFast ? "impact-fill-fast" : isSlow ? "impact-fill-slow" : ""}" style="width: ${pctWidth}%;"></div>
      </div>
    </div>
  `;
}

function renderBehaviorsRows(data) {
  const tbody = document.getElementById("behaviors-tbody");
  const zones = data.active_zones;
  const list = data.behaviors || [];
  const kpiShort = data.kpi?.short_label || state.kpiKey || "TC";

  const thMean = document.getElementById("th-p2-kpi-mean");
  const thComp = document.getElementById("th-p2-kpi-comp");
  const thImp = document.getElementById("th-p2-kpi-imp");
  if (thMean) thMean.innerHTML = `${kpiShort} <small>(Con B)</small>`;
  if (thComp) thComp.innerHTML = `${kpiShort}<sub>comp</sub> <small>(Senza B)</small>`;
  if (thImp) thImp.innerHTML = `Impatto (${kpiShort}<sub>comp</sub> &minus; ${kpiShort})`;

  const countLbl = document.getElementById("p2-table-count-label");
  if (countLbl) {
    countLbl.textContent = `(${data.summaries?.selected?.active_label || list.length} behaviors attivi nelle fasce selezionate)`;
  }

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;">Nessun Behavior estratto per questa configurazione &gamma;. Seleziona un altro livello di astrazione.</td></tr>`;
    return;
  }

  const maxAbsImp = Math.max(1, ...list.map((b) => Math.abs(b.selected.improvement || 0)));
  const isVisual = state.p2TableMode !== "numeric";

  const rowsHtml = list.map((b) => {
    const isSelected = b.behavior_idx === state.selectedBehaviorIdx;
    const isChecked = state.checkedBehaviorIndices.has(b.behavior_idx);
    const objChips = (b.objects_involved || [])
      .map((o) => `<span class="obj-chip">${o}</span>`)
      .join("");

    const sCell = isVisual
      ? renderVisualSupportCell(b, zones)
      : renderMetricCellForZones(b, "S", zones, false);

    const tcCell = isVisual
      ? `<strong>${formatKpi(b.selected.TC)}</strong>`
      : renderMetricCellForZones(b, "TC", zones, true);

    const tcCompCell = isVisual
      ? `<span class="muted-text">${formatKpi(b.selected.TC_comp)}</span>`
      : renderMetricCellForZones(b, "TC_comp", zones, true);

    const impCell = isVisual
      ? renderVisualImpactCell(b, maxAbsImp)
      : renderMetricCellForZones(b, "improvement", zones, true);

    return `<tr class="${isSelected ? "selected-row" : ""}" data-bidx="${b.behavior_idx}">
      <td style="text-align:center;" class="chk-cell">
        <input type="checkbox" class="beh-compare-chk" data-bidx="${b.behavior_idx}" ${isChecked ? "checked" : ""} />
      </td>
      <td><span class="beh-id-badge">${b.id}</span></td>
      <td>
        <span class="flow-preview" style="margin-left:0;font-weight:600;color:var(--text-main);">${b.short_flow}</span>
      </td>
      <td>${objChips || "-"}</td>
      <td class="metric-cell">${sCell}</td>
      <td class="metric-cell">${tcCell}</td>
      <td class="metric-cell">${tcCompCell}</td>
      <td class="metric-cell">${impCell}</td>
      <td style="text-align:center;">
        <button class="btn btn-xs btn-primary btn-inspect-beh" data-bidx="${b.behavior_idx}">🔍 Rete</button>
      </td>
    </tr>`;
  });

  tbody.innerHTML = rowsHtml.join("");

  // Populate quick-jump behavior dropdown on Page 3
  const jumpSel = document.getElementById("select-jump-behavior");
  if (jumpSel) {
    jumpSel.innerHTML = list
      .map(
        (b) =>
          `<option value="${b.behavior_idx}" ${b.behavior_idx === state.selectedBehaviorIdx ? "selected" : ""}>${b.id} — ${b.short_flow} (S=${b.global.S})</option>`
      )
      .join("");
  }

  // Row click handler (loads single behavior inspection and opens Page 3)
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
      switchToPage("page-3");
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
  const countEl = document.getElementById("compare-count");
  if (countEl) countEl.textContent = count;
  const btnComp = document.getElementById("btn-compare-selected");
  if (btnComp) btnComp.disabled = count < 2;

  // Se ci troviamo nella pagina 4, aggiorna in tempo reale lo stato
  const navSelect = document.getElementById("nav-page-select");
  if (navSelect && navSelect.value === "page-4") {
    updateComparePageView();
  }
}

// ============================================================================
// PHASE 3.1: SINGLE BEHAVIOR INSPECTION (Clean & Focused Layout as in Mockup p.4)
// ============================================================================
async function loadBehaviorDetail(behaviorIdx) {
  const params = buildFilterQueryParams();
  const res = await fetch(`/api/phase3/behavior/${state.cfgIdx}/${behaviorIdx}?${params.toString()}`);
  if (!res.ok) return;
  const data = await res.json();
  if (data.status !== "ok") return;

  state.lastDetailData = data;
  const kpiShort = data.kpi?.key || state.kpiKey;

  const titleEl = document.getElementById("detail-title");
  if (titleEl) titleEl.textContent = `${data.id} (${data.name}) — ${data.description.short_name}`;
  const badgeIdEl = document.getElementById("det-badge-id");
  if (badgeIdEl) badgeIdEl.textContent = data.id;
  const oldLblIdEl = document.getElementById("det-lbl-id");
  if (oldLblIdEl) oldLblIdEl.textContent = data.id;
  const subEl = document.getElementById("detail-subtitle");
  if (subEl) subEl.textContent = `${data.description.short_name} (${data.classification})`;

  document.querySelectorAll(".det-b-ref").forEach((el) => {
    el.textContent = data.id;
  });

  // Dynamic KPI labels in the 4 boxes so they reflect whichever KPI is selected (TC, C, S, N_EV...)
  const lblMeanKpi = document.getElementById("det-lbl-mean-kpi");
  if (lblMeanKpi) lblMeanKpi.textContent = `Mean ${kpiShort}`;
  const lblWithoutKpi = document.getElementById("det-lbl-without-kpi");
  if (lblWithoutKpi) lblWithoutKpi.textContent = `${kpiShort} w/out ${data.id}`;
  const lblDiffKpi = document.getElementById("det-lbl-diff-kpi");
  if (lblDiffKpi) lblDiffKpi.innerHTML = `${kpiShort}<sub>comp</sub> - ${kpiShort}`;
  const scatterTitle = document.getElementById("det-scatter-title");
  if (scatterTitle) scatterTitle.textContent = `PE per ${kpiShort} (Con vs Senza ${data.id})`;
  const ringTitle = document.getElementById("det-ring-title");
  if (ringTitle) ringTitle.textContent = `Fasce PE (${kpiShort})`;

  const sideBehInfo = document.getElementById("sidebar-selected-beh-info");
  if (sideBehInfo) {
    sideBehInfo.innerHTML = `Behavior ispezionato: <strong>${data.id}</strong> (${data.description.short_name})`;
  }
  const jumpSel = document.getElementById("select-jump-behavior");
  if (jumpSel) {
    jumpSel.value = String(behaviorIdx);
  }

  const gs = data.global_stats;
  document.getElementById("det-kpi-support").textContent = `${gs.S} PE`;
  document.getElementById("det-kpi-support-pct").textContent = `${gs.support_pct}% del totale`;
  document.getElementById("det-kpi-tc").textContent = formatKpi(gs.TC);
  document.getElementById("det-kpi-tc-comp").textContent = formatKpi(gs.TC_comp);

  const impEl = document.getElementById("det-kpi-imp");
  impEl.textContent = formatKpi(gs.improvement);
  impEl.className = "mini-kpi-val " + (gs.improvement > 0 ? "pos-imp" : gs.improvement < 0 ? "neg-imp" : "");
  document.getElementById("det-kpi-imp-tag").textContent =
    gs.improvement > 0
      ? `⚡ Riduce ${kpiShort}`
      : gs.improvement < 0
      ? `🔺 Aumenta ${kpiShort}`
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
          backgroundColor: "rgba(37, 99, 235, 0.8)",
          pointRadius: 3,
        },
        {
          label: `Senza ${data.id}`,
          data: data.scatter.without_behavior,
          backgroundColor: "rgba(148, 163, 184, 0.35)",
          pointRadius: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "top", labels: { boxWidth: 8, font: { size: 10 }, padding: 6 } },
        tooltip: {
          callbacks: {
            label: (ctxItem) => {
              const raw = ctxItem.raw;
              return `${raw.pe_id}: ${formatKpi(raw.y)}`;
            },
          },
        },
      },
      scales: {
        x: {
          display: false,
        },
        y: {
          ticks: {
            maxTicksLimit: 5,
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
  const kpiShort = data.kpi?.key || state.kpiKey;

  // Compact hollow circle (Donut with thin colored border, empty inside)
  state.pieChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: [
        `Sotto media (${pz.low.pct}%)`,
        `In media (${pz.mid.pct}%)`,
        `Sopra media (${pz.high.pct}%)`,
      ],
      datasets: [
        {
          data: [pz.low.count, pz.mid.count, pz.high.count],
          backgroundColor: ["#22c55e", "#eab308", "#ef4444"],
          borderColor: "#ffffff",
          borderWidth: 2,
          hoverOffset: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "76%", // Empty center with thin colored ring border
      plugins: {
        legend: { display: false },
        tooltip: { enabled: true },
      },
    },
  });

  // Render clean compact percentages next to the hollow ring
  const legEl = document.getElementById("det-ring-legend");
  if (legEl) {
    legEl.innerHTML = `
      <div><span class="zone-tag-dot dot-low"></span>Sotto media: <strong>${pz.low.pct}%</strong> <small>(${pz.low.count})</small></div>
      <div><span class="zone-tag-dot dot-mid"></span>In media: <strong>${pz.mid.pct}%</strong> <small>(${pz.mid.count})</small></div>
      <div><span class="zone-tag-dot dot-high"></span>Sopra media: <strong>${pz.high.pct}%</strong> <small>(${pz.high.count})</small></div>
    `;
  }
}

function openChartZoomModal(mode) {
  if (!state.lastDetailData) return;
  const data = state.lastDetailData;
  const kpiShort = data.kpi?.key || state.kpiKey;
  const pz = data.pie_zones;

  const modal = document.getElementById("chart-zoom-modal");
  const titleEl = document.getElementById("zoom-modal-title");
  const detailsEl = document.getElementById("zoom-modal-details");
  const chartBoxEl = document.getElementById("zoom-chart-box");
  const sheetEl = document.getElementById("detail-parametric-sheet");

  if (state.zoomModalChart) {
    state.zoomModalChart.destroy();
    state.zoomModalChart = null;
  }

  modal.classList.remove("hidden");

  if (mode === "sheet") {
    titleEl.textContent = `Scheda Descrittiva — ${data.id} (${data.description.short_name})`;
    chartBoxEl?.classList.add("hidden");
    detailsEl?.classList.add("hidden");
    sheetEl?.classList.remove("hidden");
    return;
  }

  // Otherwise show chart box and hide textual sheet
  chartBoxEl?.classList.remove("hidden");
  detailsEl?.classList.remove("hidden");
  sheetEl?.classList.add("hidden");

  const ctx = document.getElementById("zoom-modal-canvas").getContext("2d");

  if (mode === "ring") {
    titleEl.textContent = `Ripartizione PE di ${data.id} per fasce di ${kpiShort}`;
    state.zoomModalChart = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: [
          `${kpiShort} sotto media (${pz.low.pct}% — ${pz.low.count} PE)`,
          `${kpiShort} in media (${pz.mid.pct}% — ${pz.mid.count} PE)`,
          `${kpiShort} sopra media (${pz.high.pct}% — ${pz.high.count} PE)`,
        ],
        datasets: [
          {
            data: [pz.low.count, pz.mid.count, pz.high.count],
            backgroundColor: ["#22c55e", "#eab308", "#ef4444"],
            borderColor: "#ffffff",
            borderWidth: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "72%",
        plugins: {
          legend: { position: "bottom", labels: { font: { size: 13 }, padding: 16 } },
        },
      },
    });
    detailsEl.innerHTML = `
      <div style="display:flex;justify-content:space-around;text-align:center;padding-top:8px;">
        <span class="band-val low">Sotto media: ${pz.low.count} PE (${pz.low.pct}%)</span>
        <span class="band-val mid">In media: ${pz.mid.count} PE (${pz.mid.pct}%)</span>
        <span class="band-val high">Sopra media: ${pz.high.count} PE (${pz.high.pct}%)</span>
      </div>
    `;
  } else {
    titleEl.textContent = `Distribuzione PE per ${kpiShort} — Con ${data.id} vs Senza ${data.id}`;
    state.zoomModalChart = new Chart(ctx, {
      type: "scatter",
      data: {
        datasets: [
          {
            label: `Con ${data.id} (Media: ${formatKpi(data.global_stats.TC)})`,
            data: data.scatter.with_behavior,
            backgroundColor: "rgba(37, 99, 235, 0.85)",
            pointRadius: 5,
          },
          {
            label: `Senza ${data.id} (Media: ${formatKpi(data.global_stats.TC_comp)})`,
            data: data.scatter.without_behavior,
            backgroundColor: "rgba(148, 163, 184, 0.5)",
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "top", labels: { font: { size: 12 } } },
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
          x: { title: { display: true, text: "Indice Process Execution (PE)" } },
          y: {
            title: { display: true, text: data.kpi.label },
            ticks: { callback: (v) => formatKpi(v) },
          },
        },
      },
    });
    detailsEl.innerHTML = "";
  }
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
        "font-weight": "bold",
        "text-wrap": "wrap",
        "text-max-width": "130px",
        color: "#0f172a",
      },
    },
    // Petri Net Transition (Activity rectangle)
    {
      selector: 'node[node_type = "transition"], node[node_type = "activity"]',
      style: {
        shape: "round-rectangle",
        width: (ele) => Math.max(88, Math.min(180, String(ele.data("label") || "").length * 6.8 + 22)),
        height: (ele) => (String(ele.data("label") || "").length > 22 ? 46 : 34),
        padding: "8px",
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
        "font-weight": "bold",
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
// PHASE 4: SIDE-BY-SIDE BEHAVIOR COMPARISON (Pagina 4 Dedicata)
// ============================================================================
function updateComparePageView() {
  const emptyBox = document.getElementById("compare-empty-state");
  const contentBox = document.getElementById("compare-content-container");
  const count = state.checkedBehaviorIndices.size;

  if (count < 2) {
    if (emptyBox) emptyBox.classList.remove("hidden");
    if (contentBox) contentBox.classList.add("hidden");
  } else {
    if (emptyBox) emptyBox.classList.add("hidden");
    if (contentBox) contentBox.classList.remove("hidden");
    runBehaviorComparison();
  }
}

async function runBehaviorComparison() {
  const ids = Array.from(state.checkedBehaviorIndices);
  if (ids.length < 2) {
    updateComparePageView();
    return;
  }

  const params = buildFilterQueryParams();
  params.set("ids", ids.join(","));

  const res = await fetch(`/api/phase3/compare?${params.toString()}`);
  const data = await res.json();
  if (data.status !== "ok") return;

  const panel = document.getElementById("compare-content-container");
  if (panel) panel.classList.remove("hidden");
  const emptyBox = document.getElementById("compare-empty-state");
  if (emptyBox) emptyBox.classList.add("hidden");

  const ov = data.overlap;
  const banner = document.getElementById("compare-overlap-banner");
  if (banner) {
    banner.innerHTML = `
      <div>
        <strong>Analisi Sovrapposizione Strutturale &amp; Esecuzioni:</strong>
        Attività condivise (in verde): <strong>${ov.shared_activities.join(", ") || "Nessuna"}</strong>
      </div>
      <div>
        Co-occorrenza nelle stesse PE: <strong>${ov.pe_co_occurrence_count} PE</strong>
        (Indice di Jaccard: <strong>${ov.pe_jaccard_pct}%</strong> su ${ov.pe_union_count} PE totali coinvolte)
      </div>
    `;
  }

  // Destroy previous compare cytoscape instances
  state.compareCyList.forEach((cy) => cy.destroy());
  state.compareCyList = [];

  const grid = document.getElementById("compare-grid");
  if (!grid) return;
  grid.innerHTML = data.items
    .map(
      (item, idx) => `
      <div class="compare-item-card">
        <div class="compare-item-header">
          <div>
            <span class="beh-id-badge">${item.id}</span>
            <strong style="margin-left:6px;">${item.description.short_name}</strong>
          </div>
          <span class="muted-text">S = ${item.global_stats.S} (${item.global_stats.support_pct}%) | ${state.kpiKey} = ${formatKpi(item.global_stats.TC)}</span>
        </div>
        <div class="compare-cy-box" id="compare-cy-${idx}"></div>
        <div class="compare-item-meta">
          <div><strong>Attività Esclusive (in giallo):</strong> ${item.comparison_highlights.exclusive_activities.join(", ") || "Nessuna (sotto-insieme)"}</div>
          <div><strong>Ripartizione Fasce PE:</strong>
            <span class="band-val low">Sotto media: ${item.pie_zones.low.pct}% (${item.pie_zones.low.count})</span>
            <span class="band-val mid">In media: ${item.pie_zones.mid.pct}% (${item.pie_zones.mid.count})</span>
            <span class="band-val high">Sopra media: ${item.pie_zones.high.pct}% (${item.pie_zones.high.count})</span>
          </div>
          <div><strong>Impatto (${state.kpiKey}<sub>comp</sub> - ${state.kpiKey}):</strong>
            <span class="${item.global_stats.improvement >= 0 ? "pos-imp" : "neg-imp"}">${formatKpi(item.global_stats.improvement)}</span>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  data.items.forEach((item, idx) => {
    const box = document.getElementById(`compare-cy-${idx}`);
    if (!box) return;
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

  setTimeout(() => {
    state.compareCyList.forEach((cy) => {
      cy.resize();
      cy.fit(undefined, 24);
    });
  }, 80);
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

function switchToPage(pageId) {
  const s1 = document.getElementById("section-phase1");
  const s2 = document.getElementById("section-phase2");
  const s3 = document.getElementById("section-phase3");
  const s4 = document.getElementById("section-phase4");

  if (s1) s1.classList.toggle("hidden", pageId !== "page-1");
  if (s2) s2.classList.toggle("hidden", pageId !== "page-2");
  if (s3) s3.classList.toggle("hidden", pageId !== "page-3");
  if (s4) s4.classList.toggle("hidden", pageId !== "page-4");

  // Sync left dropdown
  const navSelect = document.getElementById("nav-page-select");
  if (navSelect && navSelect.value !== pageId) {
    navSelect.value = pageId;
  }

  // Sync left accordion buttons
  document.querySelectorAll(".sidebar-nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.page === pageId);
  });

  // Resize charts / Cytoscape canvases when their page becomes visible
  setTimeout(() => {
    if (pageId === "page-1" && state.gaussianChart) {
      state.gaussianChart.resize();
    } else if (pageId === "page-2") {
      if (state.behaviorsData) {
        renderP2ExecutiveDashboard(state.behaviorsData);
      }
    } else if (pageId === "page-3") {
      if (state.lastDetailData) {
        renderDetailScatterChart(state.lastDetailData);
        renderDetailPieChart(state.lastDetailData);
        renderDetailGraph(state.lastDetailData);
      } else {
        loadBehaviorDetail(state.selectedBehaviorIdx);
      }
    } else if (pageId === "page-4") {
      updateComparePageView();
      state.compareCyList.forEach((cy) => {
        cy.resize();
        cy.fit(undefined, 24);
      });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, 50);
}

function bindUIEvents() {
  // Left Sidebar toggle button (hamburger)
  const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
  if (btnToggleSidebar) {
    btnToggleSidebar.addEventListener("click", () => {
      document.getElementById("left-sidebar").classList.toggle("collapsed");
      setTimeout(() => {
        if (state.gaussianChart) state.gaussianChart.resize();
        if (state.detailCy) {
          state.detailCy.resize();
          state.detailCy.fit(undefined, 24);
        }
      }, 240);
    });
  }

  // Left Sidebar dropdown (<select>)
  const navPageSelect = document.getElementById("nav-page-select");
  if (navPageSelect) {
    navPageSelect.addEventListener("change", (e) => {
      switchToPage(e.target.value);
    });
  }

  // Left Sidebar collapsible accordion header
  const btnAccordion = document.getElementById("btn-accordion-pages");
  if (btnAccordion) {
    btnAccordion.addEventListener("click", () => {
      btnAccordion.classList.toggle("open");
      document.getElementById("accordion-pages-list").classList.toggle("hidden");
    });
  }

  // Left Sidebar page items
  document.querySelectorAll(".sidebar-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchToPage(btn.dataset.page);
    });
  });

  // Quick navigation buttons between pages
  document.getElementById("btn-goto-page2")?.addEventListener("click", () => switchToPage("page-2"));
  document.getElementById("btn-back-page1")?.addEventListener("click", () => switchToPage("page-1"));
  document.getElementById("btn-goto-page3")?.addEventListener("click", () => switchToPage("page-3"));
  document.getElementById("btn-back-page2")?.addEventListener("click", () => switchToPage("page-2"));

  // Behavior selector dropdown on Page 3
  document.getElementById("select-jump-behavior")?.addEventListener("change", (e) => {
    const bIdx = Number(e.target.value);
    state.selectedBehaviorIdx = bIdx;
    loadBehaviorDetail(bIdx);
  });

  // KPI selector dropdown on Page 3
  document.getElementById("select-detail-kpi")?.addEventListener("change", (e) => {
    state.kpiKey = e.target.value;
    const topKpiSel = document.getElementById("select-kpi");
    const filterKpiSel = document.getElementById("filter-kpi-select");
    if (topKpiSel) topKpiSel.value = state.kpiKey;
    if (filterKpiSel) filterKpiSel.value = state.kpiKey;
    refreshAllViews();
  });

  // Open textual parametric sheet inside the popup modal on Page 3
  document.getElementById("btn-toggle-sheet")?.addEventListener("click", () => {
    openChartZoomModal("sheet");
  });

  // Click-to-zoom on Ring and Scatter cards in Page 3
  document.getElementById("card-zoom-ring")?.addEventListener("click", () => openChartZoomModal("ring"));
  document.getElementById("card-zoom-scatter")?.addEventListener("click", () => openChartZoomModal("scatter"));
  document.getElementById("btn-close-zoom-modal")?.addEventListener("click", () => {
    document.getElementById("chart-zoom-modal")?.classList.add("hidden");
  });
  document.getElementById("chart-zoom-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "chart-zoom-modal") {
      document.getElementById("chart-zoom-modal")?.classList.add("hidden");
    }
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
    const filterKpiSel = document.getElementById("filter-kpi-select");
    const detailKpiSel = document.getElementById("select-detail-kpi");
    if (filterKpiSel) filterKpiSel.value = state.kpiKey;
    if (detailKpiSel) detailKpiSel.value = state.kpiKey;
    refreshAllViews();
  });

  document.getElementById("select-unit-fmt").addEventListener("change", (e) => {
    state.unitFmt = e.target.value;
    refreshAllViews();
  });

  // Filter controls inside "Filtra PE" chart card (Mockup p.6: "Filtra per ..." + "Inserisci soglia ...")
  const filterKpiSelect = document.getElementById("filter-kpi-select");
  if (filterKpiSelect) {
    filterKpiSelect.addEventListener("change", (e) => {
      state.kpiKey = e.target.value;
      const topKpiSel = document.getElementById("select-kpi");
      const detailKpiSel = document.getElementById("select-detail-kpi");
      if (topKpiSel) topKpiSel.value = state.kpiKey;
      if (detailKpiSel) detailKpiSel.value = state.kpiKey;
      state.peOffset = 0;
      refreshAllViews();
    });
  }

  document.getElementById("btn-apply-threshold").addEventListener("click", () => {
    state.thresholdPct = Number(document.getElementById("input-threshold-pct").value) || 5.0;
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

  // Page 2 Table mode toggle (Visual Bars vs Numeric per Zone)
  document.getElementById("btn-p2-mode-visual")?.addEventListener("click", () => {
    state.p2TableMode = "visual";
    document.getElementById("btn-p2-mode-visual")?.classList.add("active");
    document.getElementById("btn-p2-mode-numeric")?.classList.remove("active");
    if (state.behaviorsData) renderBehaviorsRows(state.behaviorsData);
  });

  document.getElementById("btn-p2-mode-numeric")?.addEventListener("click", () => {
    state.p2TableMode = "numeric";
    document.getElementById("btn-p2-mode-numeric")?.classList.add("active");
    document.getElementById("btn-p2-mode-visual")?.classList.remove("active");
    if (state.behaviorsData) renderBehaviorsRows(state.behaviorsData);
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
    switchToPage("page-4");
  });

  // Page 4 navigation and control events
  document.getElementById("btn-empty-goto-page2")?.addEventListener("click", () => {
    switchToPage("page-2");
  });

  document.getElementById("btn-nav-to-page2")?.addEventListener("click", () => {
    switchToPage("page-2");
  });

  document.getElementById("btn-clear-selection")?.addEventListener("click", () => {
    state.checkedBehaviorIndices.clear();
    document.querySelectorAll(".beh-compare-chk").forEach((chk) => (chk.checked = false));
    const allChk = document.getElementById("chk-select-all-beh");
    if (allChk) allChk.checked = false;
    updateCompareButtonState();
    updateComparePageView();
  });

  // Detail Graph mode toggle on Page 3 (OCPN vs DAG)
  document.getElementById("btn-mode-ocpn")?.addEventListener("click", () => {
    state.detailGraphMode = "ocpn";
    document.getElementById("btn-mode-ocpn")?.classList.add("active");
    document.getElementById("btn-mode-dag")?.classList.remove("active");
    document.getElementById("btn-compare-mode-ocpn")?.classList.add("active");
    document.getElementById("btn-compare-mode-dag")?.classList.remove("active");
    if (state.lastDetailData) renderDetailGraph(state.lastDetailData);
  });

  document.getElementById("btn-mode-dag")?.addEventListener("click", () => {
    state.detailGraphMode = "dag";
    document.getElementById("btn-mode-dag")?.classList.add("active");
    document.getElementById("btn-mode-ocpn")?.classList.remove("active");
    document.getElementById("btn-compare-mode-dag")?.classList.add("active");
    document.getElementById("btn-compare-mode-ocpn")?.classList.remove("active");
    if (state.lastDetailData) renderDetailGraph(state.lastDetailData);
  });

  // Compare Graph mode toggle on Page 4 (OCPN vs DAG)
  document.getElementById("btn-compare-mode-ocpn")?.addEventListener("click", () => {
    state.detailGraphMode = "ocpn";
    document.getElementById("btn-compare-mode-ocpn")?.classList.add("active");
    document.getElementById("btn-compare-mode-dag")?.classList.remove("active");
    document.getElementById("btn-mode-ocpn")?.classList.add("active");
    document.getElementById("btn-mode-dag")?.classList.remove("active");
    runBehaviorComparison();
  });

  document.getElementById("btn-compare-mode-dag")?.addEventListener("click", () => {
    state.detailGraphMode = "dag";
    document.getElementById("btn-compare-mode-dag")?.classList.add("active");
    document.getElementById("btn-compare-mode-ocpn")?.classList.remove("active");
    document.getElementById("btn-mode-dag")?.classList.add("active");
    document.getElementById("btn-mode-ocpn")?.classList.remove("active");
    runBehaviorComparison();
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
