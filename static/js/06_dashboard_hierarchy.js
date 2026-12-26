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

