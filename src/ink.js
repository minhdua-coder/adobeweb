// Freehand ink strokes (the Draw tool).
// Points are kept in PDF units (points at scale 1, top-left origin of the page as
// shown), like rectangles and text boxes, so they follow zoom and export as is.
// Each page gets its own SVG layer above the rectangles.

const SVG_NS = 'http://www.w3.org/2000/svg';

const COLORS = ['#000000', '#ffffff', '#9e9e9e', '#e34850', '#f29423', '#f5d30f', '#2d9d78', '#2b6fd6', '#8e4ec6'];
const WIDTHS = [1, 2, 3, 5, 8];
const DEFAULT_STYLE = { color: '#2b6fd6', width: 2 };

const MIN_STEP_PX = 1.5; // screen pixels between kept points while drawing
const SIMPLIFY_PX = 0.35; // screen pixels of error allowed when the stroke is tidied up
const SMOOTHING = 0.5; // 0 = raw input, closer to 1 = smoother and laggier
const TAP_PX = 3; // a press that moves less than this is a tap

/* ---------- Geometry helpers (also used by the PDF export) ---------- */

// Flat [x0, y0, x1, y1, ...] -> path segments, smoothed with quadratic curves
// through the midpoints of consecutive points.
export function inkSegments(pts) {
  const n = pts.length / 2;
  if (n < 1) return [];
  const P = (i) => [pts[i * 2], pts[i * 2 + 1]];
  const segs = [['M', ...P(0)]];
  if (n === 1) {
    segs.push(['L', ...P(0)]); // a dot: zero-length line with round caps
    return segs;
  }
  if (n === 2) {
    segs.push(['L', ...P(1)]);
    return segs;
  }
  for (let i = 1; i < n - 1; i++) {
    const [x, y] = P(i);
    const [nx, ny] = P(i + 1);
    segs.push(['Q', x, y, (x + nx) / 2, (y + ny) / 2]);
  }
  segs.push(['L', ...P(n - 1)]);
  return segs;
}

export function inkPathData(pts) {
  const r = (v) => Math.round(v * 100) / 100;
  return inkSegments(pts)
    .map(([cmd, ...v]) => cmd + v.map(r).join(' '))
    .join('');
}

// Ramer-Douglas-Peucker on a flat point list
function simplify(pts, tol) {
  const n = pts.length / 2;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a * 2], ay = pts[a * 2 + 1];
    const dx = pts[b * 2] - ax, dy = pts[b * 2 + 1] - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax, py = pts[i * 2 + 1] - ay;
      let d2;
      if (len2 === 0) d2 = px * px + py * py;
      else {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        const ex = px - t * dx, ey = py - t * dy;
        d2 = ex * ex + ey * ey;
      }
      if (d2 > maxD) {
        maxD = d2;
        idx = i;
      }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

function bounds(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]);
    y1 = Math.max(y1, pts[i + 1]);
  }
  return { x0, y0, x1, y1 };
}

/* ---------- The tool ---------- */

export function createInk({ onChange = () => {}, onSelect = () => {} } = {}) {
  const layers = new Map(); // pageNum -> { svg, viewport }
  const strokes = new Map(); // pageNum -> stroke[]  { id, color, width, points: number[] }
  let tool = 'Select';
  let selected = null; // { page, id }
  let drawing = null; // { page, pointerId, raw: [x,y], pts: number[], path, startX, startY, moved, hitId }
  let nextId = 1;
  let style = { ...DEFAULT_STYLE };
  let popMode = null; // 'pen' (settings for new strokes) | 'stroke' (the selected stroke) | null

  /* ---------- Popover ---------- */
  const pop = buildPopover();
  document.body.appendChild(pop);

  function buildPopover() {
    const el = document.createElement('div');
    el.className = 'shape-pop ink-pop';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Pen color and width');
    const swatches = COLORS.map(
      (c) => `<button type="button" class="sp-swatch" data-color="${c}" title="${c}" style="background:${c}"></button>`,
    ).join('');
    el.innerHTML = `
      <div class="sp-row">
        <span class="sp-label">Color</span>
        <div class="sp-swatches">
          ${swatches}
          <label class="sp-custom" title="Custom color"><input type="color" value="#2b6fd6" /></label>
        </div>
      </div>
      <div class="sp-row">
        <span class="sp-label">Thickness</span>
        <div class="sp-widths">
          ${WIDTHS.map((w) => `<button type="button" class="sp-width" data-width="${w}" title="${w} pt"><span style="height:${Math.min(w, 8)}px"></span></button>`).join('')}
        </div>
      </div>
      <div class="sp-foot"><button type="button" class="sp-delete">Delete drawing</button></div>`;

    el.addEventListener('click', (e) => {
      const sw = e.target.closest('.sp-swatch');
      if (sw) return applyStyle({ color: sw.dataset.color });
      const wb = e.target.closest('.sp-width');
      if (wb) return applyStyle({ width: Number(wb.dataset.width) });
      if (e.target.closest('.sp-delete')) deleteSelected();
    });
    el.addEventListener('input', (e) => {
      if (e.target.matches('input[type="color"]')) applyStyle({ color: e.target.value });
    });
    return el;
  }

  function current() {
    return popMode === 'stroke' ? getSelected() || style : style;
  }

  function syncPopover() {
    const s = current();
    let matched = false;
    pop.querySelectorAll('.sp-swatch').forEach((b) => {
      const on = b.dataset.color.toLowerCase() === s.color.toLowerCase();
      b.classList.toggle('active', on);
      matched ||= on;
    });
    const custom = pop.querySelector('.sp-custom');
    custom.classList.toggle('active', !matched);
    custom.querySelector('input').value = s.color;
    pop.querySelectorAll('.sp-width').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.width) === s.width),
    );
    pop.querySelector('.sp-foot').hidden = popMode !== 'stroke';
  }

  function placePopover(left, top) {
    pop.hidden = false;
    const margin = 8;
    const { width, height } = pop.getBoundingClientRect();
    left = Math.min(left, window.innerWidth - width - margin);
    top = Math.min(top, window.innerHeight - height - margin);
    pop.style.left = `${Math.max(margin, left)}px`;
    pop.style.top = `${Math.max(margin, top)}px`;
  }

  function openAtCursor(clientX, clientY) {
    popMode = 'stroke';
    syncPopover();
    pop.hidden = false;
    const { width, height } = pop.getBoundingClientRect();
    let left = clientX + 10;
    let top = clientY + 10;
    if (left + width > window.innerWidth - 8) left = clientX - width - 10;
    if (top + height > window.innerHeight - 8) top = clientY - height - 10;
    placePopover(left, top);
  }

  // Pen settings, shown beside the Draw button on the tool rail
  function openPen(anchor) {
    popMode = 'pen';
    syncPopover();
    pop.hidden = false;
    const r = anchor?.getBoundingClientRect?.();
    if (r) placePopover(r.right + 8, r.top);
    else placePopover(80, 120);
  }

  function closePopover() {
    pop.hidden = true;
    popMode = null;
  }

  function applyStyle(patch) {
    if (patch.color && !/^#[0-9a-f]{6}$/i.test(patch.color)) return;
    style = { ...style, ...patch };
    const s = popMode === 'stroke' ? getSelected() : null;
    if (s) {
      Object.assign(s, patch);
      renderLayer(selected.page);
      onChange();
    }
    syncPopover();
  }

  /* ---------- Data ---------- */
  function list(page) {
    if (!strokes.has(page)) strokes.set(page, []);
    return strokes.get(page);
  }

  function getSelected() {
    if (!selected) return null;
    return list(selected.page).find((s) => s.id === selected.id) || null;
  }

  function select(page, id) {
    const prev = selected;
    selected = id == null ? null : { page, id };
    if (prev) renderLayer(prev.page);
    if (selected && (!prev || prev.page !== page)) renderLayer(page);
    if (selected) onSelect();
    else if (popMode === 'stroke') closePopover();
  }

  function deleteSelected() {
    if (!selected) return;
    const { page } = selected;
    const arr = list(page);
    const i = arr.findIndex((s) => s.id === selected.id);
    if (i >= 0) arr.splice(i, 1);
    selected = null;
    closePopover();
    renderLayer(page);
    onChange();
  }

  /* ---------- Rendering ---------- */
  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function renderLayer(page) {
    const layer = layers.get(page);
    if (!layer) return;
    const { svg } = layer;
    svg.replaceChildren();
    for (const s of list(page)) {
      const d = inkPathData(s.points);
      const g = svgEl('g', { class: 'ink', 'data-id': s.id });
      // Wide transparent copy so thin lines are easy to click
      g.appendChild(svgEl('path', { class: 'ink-hit', d, 'stroke-width': s.width + 6 }));
      g.appendChild(svgEl('path', { class: 'ink-line', d, stroke: s.color, 'stroke-width': s.width }));
      svg.appendChild(g);
      if (selected && selected.page === page && selected.id === s.id) {
        const b = bounds(s.points);
        const pad = s.width / 2 + 2;
        svg.appendChild(
          svgEl('rect', {
            class: 'shape-sel',
            x: b.x0 - pad,
            y: b.y0 - pad,
            width: b.x1 - b.x0 + pad * 2,
            height: b.y1 - b.y0 + pad * 2,
          }),
        );
      }
    }
    if (drawing && drawing.page === page) svg.appendChild(drawing.path);
  }

  /* ---------- Pointer handling ---------- */
  function attachPage(pageEl, page, viewport) {
    const svg = svgEl('svg', {
      class: 'ink-layer',
      viewBox: `0 0 ${viewport.width} ${viewport.height}`,
      preserveAspectRatio: 'none',
    });
    pageEl.appendChild(svg);
    layers.set(page, { svg, viewport });
    renderLayer(page);

    // Screen pixels per PDF point for this page right now
    const pxPerPt = () => svg.getBoundingClientRect().width / viewport.width || 1;

    const toPdf = (e) => {
      const r = svg.getBoundingClientRect();
      return [
        Math.max(0, Math.min(viewport.width, ((e.clientX - r.left) / r.width) * viewport.width)),
        Math.max(0, Math.min(viewport.height, ((e.clientY - r.top) / r.height) * viewport.height)),
      ];
    };

    const hitId = (e) => {
      const g = e.target.closest?.('g.ink');
      return g ? Number(g.dataset.id) : null;
    };

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (tool !== 'Draw') {
        // Other tools: a click on a drawing selects it
        const id = hitId(e);
        if (id == null) return;
        e.preventDefault();
        select(page, id);
        openAtCursor(e.clientX, e.clientY);
        return;
      }
      if (drawing) {
        // A second finger while drawing: probably a gesture, not ink
        cancelDrawing();
        return;
      }
      e.preventDefault();
      if (popMode === 'pen') closePopover();
      select(null, null);
      const p = toPdf(e);
      drawing = {
        page,
        pointerId: e.pointerId,
        raw: p,
        pts: [...p],
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        hitId: hitId(e),
        path: svgEl('path', {
          class: 'ink-line drawing',
          d: inkPathData(p),
          stroke: style.color,
          'stroke-width': style.width,
        }),
      };
      svg.setPointerCapture(e.pointerId);
      renderLayer(page);
    });

    svg.addEventListener('pointermove', (e) => {
      if (!drawing || drawing.page !== page || e.pointerId !== drawing.pointerId) return;
      if (!drawing.moved && Math.hypot(e.clientX - drawing.startX, e.clientY - drawing.startY) >= TAP_PX) {
        drawing.moved = true;
      }
      const step = MIN_STEP_PX / pxPerPt();
      const events = e.getCoalescedEvents?.() || [];
      for (const ev of events.length ? events : [e]) {
        const [rx, ry] = toPdf(ev);
        // Light smoothing of the hand's jitter
        const sx = drawing.raw[0] + (rx - drawing.raw[0]) * (1 - SMOOTHING);
        const sy = drawing.raw[1] + (ry - drawing.raw[1]) * (1 - SMOOTHING);
        drawing.raw = [sx, sy];
        const n = drawing.pts.length;
        if (Math.hypot(sx - drawing.pts[n - 2], sy - drawing.pts[n - 1]) >= step) drawing.pts.push(sx, sy);
      }
      drawing.path.setAttribute('d', inkPathData(drawing.pts));
    });

    const finish = (e, cancelled) => {
      if (!drawing || drawing.page !== page || e.pointerId !== drawing.pointerId) return;
      const d = drawing;
      drawing = null;
      if (cancelled) {
        renderLayer(page);
        return;
      }
      if (!d.moved) {
        // A tap: on a drawing it selects it, elsewhere it leaves a dot
        if (d.hitId != null) {
          select(page, d.hitId);
          openAtCursor(e.clientX, e.clientY);
          return;
        }
        d.pts = d.pts.slice(0, 2);
      } else {
        const [ex, ey] = toPdf(e);
        const n = d.pts.length;
        if (ex !== d.pts[n - 2] || ey !== d.pts[n - 1]) d.pts.push(ex, ey); // end where the pen lifted
        d.pts = simplify(d.pts, SIMPLIFY_PX / pxPerPt());
      }
      const stroke = {
        id: nextId++,
        color: style.color,
        width: style.width,
        points: d.pts.map((v) => Math.round(v * 100) / 100),
      };
      list(page).push(stroke);
      renderLayer(page);
      onChange();
    };
    svg.addEventListener('pointerup', (e) => finish(e, false));
    svg.addEventListener('pointercancel', (e) => finish(e, true));
  }

  function cancelDrawing() {
    if (!drawing) return;
    const { page } = drawing;
    drawing = null;
    renderLayer(page);
  }

  /* ---------- Global listeners ---------- */
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (pop.hidden && !selected) return;
      if (e.target.closest('.ink-pop')) return;
      if (e.target.closest('.ink-layer g.ink')) return; // handled by the layer
      if (tool === 'Draw' && e.target.closest('.ink-layer')) return;
      if (e.target.closest('.rail-btn[data-rail="Draw"]')) return; // the rail toggles the pen settings
      select(null, null);
      if (popMode === 'pen') closePopover();
    },
    true,
  );

  window.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (e.key === 'Escape') {
      if (drawing) cancelDrawing();
      else if (selected) select(null, null);
      else if (popMode === 'pen') closePopover();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !typing) {
      e.preventDefault();
      deleteSelected();
    }
  });

  return {
    attachPage,
    setTool(name) {
      if (name !== 'Draw') cancelDrawing();
      tool = name;
      document.body.classList.toggle('tool-draw', name === 'Draw');
      if (name !== 'Draw' && popMode === 'pen') closePopover();
    },
    // Show or hide the pen settings next to the Draw button
    togglePen(anchor, show) {
      if (show ?? popMode !== 'pen') {
        select(null, null);
        openPen(anchor);
      } else if (popMode === 'pen') {
        closePopover();
      }
    },
    serialize() {
      const out = {};
      for (const [page, arr] of strokes) {
        if (arr.length) out[page] = arr.map(({ color, width, points }) => ({ color, width, points: points.slice() }));
      }
      return out;
    },
    load(data) {
      strokes.clear();
      nextId = 1;
      if (!data || typeof data !== 'object') return;
      for (const [page, arr] of Object.entries(data)) {
        if (!Array.isArray(arr)) continue;
        const clean = arr
          .map((s) => ({
            color: /^#[0-9a-f]{6}$/i.test(s?.color) ? s.color : DEFAULT_STYLE.color,
            width: Math.min(50, Math.max(0.25, Number(s?.width) || DEFAULT_STYLE.width)),
            points: Array.isArray(s?.points) ? s.points.map(Number) : [],
          }))
          .filter((s) => s.points.length >= 2 && s.points.length % 2 === 0 && s.points.every(Number.isFinite))
          .map((s) => ({ id: nextId++, ...s }));
        strokes.set(Number(page), clean);
      }
    },
    deselect() {
      select(null, null);
    },
    clear() {
      layers.clear();
      strokes.clear();
      selected = null;
      drawing = null;
      closePopover();
    },
    // Close a popover that follows the cursor (scroll, zoom); the pen settings stay
    closePopover() {
      if (popMode === 'stroke') {
        pop.hidden = true;
        popMode = null;
      }
    },
  };
}
