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

