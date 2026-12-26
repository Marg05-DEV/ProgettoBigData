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

