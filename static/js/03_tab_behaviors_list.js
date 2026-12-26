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

