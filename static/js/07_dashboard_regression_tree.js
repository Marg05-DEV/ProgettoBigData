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
