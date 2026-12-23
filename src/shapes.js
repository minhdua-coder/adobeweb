// Rectangle shapes drawn on top of PDF pages.
// Shapes are kept in PDF units (points), so they follow zoom without redrawing math.
// Each page gets an SVG overlay whose viewBox matches the page size at scale 1.

const SVG_NS = 'http://www.w3.org/2000/svg';
const MIN_SIZE = 3; // points; smaller drags count as a click

const FILL_COLORS = ['none', '#ffffff', '#000000', '#9e9e9e', '#e34850', '#f29423', '#f5d30f', '#2d9d78', '#2b6fd6', '#8e4ec6'];
const LINE_COLORS = ['none', '#000000', '#ffffff', '#9e9e9e', '#e34850', '#f29423', '#f5d30f', '#2d9d78', '#2b6fd6', '#8e4ec6'];
const LINE_WIDTHS = [1, 2, 4, 6];

const DEFAULT_STYLE = { fill: 'none', stroke: '#e34850', strokeWidth: 2 };

export function createShapes({ onChange = () => {} } = {}) {
  const layers = new Map(); // pageNum -> { svg, viewport }
  const shapes = new Map(); // pageNum -> shape[]
  let tool = 'Select';
  let selected = null; // { page, id }
  let drawing = null; // { page, x0, y0, rect, pointerId }
  let nextId = 1;
  let lastStyle = { ...DEFAULT_STYLE };

  /* ---------- Popover (colour picker at the cursor) ---------- */
  const pop = buildPopover();
  document.body.appendChild(pop);

  function buildPopover() {
    const el = document.createElement('div');
    el.className = 'shape-pop';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Shape colors');
    el.innerHTML = `
      ${swatchRow('fill', 'Fill', FILL_COLORS)}
      ${swatchRow('stroke', 'Line', LINE_COLORS)}
      <div class="sp-row">
        <span class="sp-label">Line width</span>
        <div class="sp-widths">
          ${LINE_WIDTHS.map((w) => `<button type="button" class="sp-width" data-width="${w}" title="${w} pt"><span style="height:${w}px"></span></button>`).join('')}
        </div>
      </div>
      <div class="sp-foot"><button type="button" class="sp-delete">Delete shape</button></div>`;

    el.addEventListener('click', (e) => {
      const sw = e.target.closest('.sp-swatch');
      if (sw) {
        updateSelected({ [sw.parentElement.dataset.kind]: sw.dataset.color });
        return;
      }
      const wb = e.target.closest('.sp-width');
      if (wb) {
        updateSelected({ strokeWidth: Number(wb.dataset.width) });
        return;
      }
      if (e.target.closest('.sp-delete')) deleteSelected();
    });
    el.addEventListener('input', (e) => {
      const input = e.target.closest('.sp-custom input');
      if (input) updateSelected({ [input.dataset.kind]: input.value });
    });
    return el;
  }

  function swatchRow(kind, label, colors) {
    const swatches = colors
      .map((c) =>
        c === 'none'
          ? `<button type="button" class="sp-swatch none" data-color="none" title="No ${label.toLowerCase()}"></button>`
          : `<button type="button" class="sp-swatch" data-color="${c}" title="${c}" style="background:${c}"></button>`,
      )
      .join('');
    return `
      <div class="sp-row">
        <span class="sp-label">${label}</span>
        <div class="sp-swatches" data-kind="${kind}">
          ${swatches}
          <label class="sp-custom" title="Custom color"><input type="color" data-kind="${kind}" value="#2b6fd6" /></label>
        </div>
      </div>`;
  }

  function syncPopover() {
    const s = getSelected();
    if (!s) return;
    for (const kind of ['fill', 'stroke']) {
      const row = pop.querySelector(`.sp-swatches[data-kind="${kind}"]`);
      let matched = false;
      row.querySelectorAll('.sp-swatch').forEach((b) => {
        const on = b.dataset.color.toLowerCase() === s[kind].toLowerCase();
        b.classList.toggle('active', on);
        matched ||= on;
      });
      const custom = row.querySelector('.sp-custom');
      custom.classList.toggle('active', !matched);
      if (s[kind] !== 'none') custom.querySelector('input').value = s[kind];
    }
    pop.querySelectorAll('.sp-width').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.width) === s.strokeWidth),
    );
  }

  function openPopover(clientX, clientY) {
    syncPopover();
    pop.hidden = false;
    const margin = 8;
    const { width, height } = pop.getBoundingClientRect();
    let left = clientX + 10;
    let top = clientY + 10;
    if (left + width > window.innerWidth - margin) left = Math.max(margin, clientX - width - 10);
    if (top + height > window.innerHeight - margin) top = Math.max(margin, clientY - height - 10);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function closePopover() {
    pop.hidden = true;
  }

  /* ---------- Shape data ---------- */
  function list(page) {
    if (!shapes.has(page)) shapes.set(page, []);
    return shapes.get(page);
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
    if (!selected) closePopover();
  }

  function updateSelected(patch) {
    const s = getSelected();
    if (!s) return;
    Object.assign(s, patch);
    lastStyle = { fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth };
    renderLayer(selected.page);
    syncPopover();
    onChange();
  }

  function deleteSelected() {
    if (!selected) return;
    const arr = list(selected.page);
    const i = arr.findIndex((s) => s.id === selected.id);
    const page = selected.page;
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
      svg.appendChild(
        svgEl('rect', {
          class: 'shape',
          'data-id': s.id,
          x: s.x,
          y: s.y,
          width: s.w,
          height: s.h,
          fill: s.fill,
          stroke: s.stroke,
          'stroke-width': s.strokeWidth,
          'pointer-events': 'all',
        }),
      );
      if (selected && selected.page === page && selected.id === s.id) {
        const pad = s.stroke === 'none' ? 0 : s.strokeWidth / 2;
        svg.appendChild(
          svgEl('rect', {
            class: 'shape-sel',
            x: s.x - pad,
            y: s.y - pad,
            width: s.w + pad * 2,
            height: s.h + pad * 2,
          }),
        );
      }
    }
    if (drawing && drawing.page === page) svg.appendChild(drawing.rect);
  }

  /* ---------- Pointer handling ---------- */
  function toPdf(svg, viewport, e) {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * viewport.width;
    const y = ((e.clientY - r.top) / r.height) * viewport.height;
    return {
      x: Math.max(0, Math.min(viewport.width, x)),
      y: Math.max(0, Math.min(viewport.height, y)),
    };
  }

  function boxFrom(d, p, square) {
    let w = p.x - d.x0;
    let h = p.y - d.y0;
    if (square) {
      const side = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * side;
      h = Math.sign(h || 1) * side;
    }
    return {
      x: Math.min(d.x0, d.x0 + w),
      y: Math.min(d.y0, d.y0 + h),
      w: Math.abs(w),
      h: Math.abs(h),
    };
  }

  function attachPage(pageEl, page, viewport) {
    const svg = svgEl('svg', {
      class: 'annot-layer',
      viewBox: `0 0 ${viewport.width} ${viewport.height}`,
      preserveAspectRatio: 'none',
    });
    pageEl.appendChild(svg);
    layers.set(page, { svg, viewport });
    renderLayer(page);

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const hit = e.target.closest('rect.shape');
      if (hit) {
        // Click on a shape: select it and show the colours at the cursor
        e.preventDefault();
        select(page, Number(hit.dataset.id));
        openPopover(e.clientX, e.clientY);
        return;
      }
      if (tool !== 'Rectangle') return;
      e.preventDefault();
      select(null, null);
      const p = toPdf(svg, viewport, e);
      drawing = {
        page,
        x0: p.x,
        y0: p.y,
        pointerId: e.pointerId,
        rect: svgEl('rect', {
          class: 'shape drawing',
          x: p.x,
          y: p.y,
          width: 0,
          height: 0,
          fill: lastStyle.fill,
          stroke: lastStyle.stroke === 'none' ? '#2b6fd6' : lastStyle.stroke,
          'stroke-width': lastStyle.strokeWidth,
        }),
      };
      svg.setPointerCapture(e.pointerId);
      renderLayer(page);
    });

    svg.addEventListener('pointermove', (e) => {
      if (!drawing || drawing.page !== page || e.pointerId !== drawing.pointerId) return;
      const b = boxFrom(drawing, toPdf(svg, viewport, e), e.shiftKey);
      drawing.rect.setAttribute('x', b.x);
      drawing.rect.setAttribute('y', b.y);
      drawing.rect.setAttribute('width', b.w);
      drawing.rect.setAttribute('height', b.h);
    });

    const finish = (e, cancelled) => {
      if (!drawing || drawing.page !== page || e.pointerId !== drawing.pointerId) return;
      const b = boxFrom(drawing, toPdf(svg, viewport, e), e.shiftKey);
      drawing = null;
      if (cancelled || b.w < MIN_SIZE || b.h < MIN_SIZE) {
        renderLayer(page);
        return;
      }
      const shape = { id: nextId++, ...b, ...lastStyle };
      list(page).push(shape);
      select(page, shape.id);
      renderLayer(page);
      openPopover(e.clientX, e.clientY);
      onChange();
    };
    svg.addEventListener('pointerup', (e) => finish(e, false));
    svg.addEventListener('pointercancel', (e) => finish(e, true));
  }

  /* ---------- Global listeners ---------- */
  // Capture phase: runs before the layer re-renders (which detaches the clicked rect).
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (pop.hidden && !selected) return;
      if (e.target.closest('.shape-pop') || e.target.closest('.annot-layer rect.shape')) return;
      if (e.target.closest('.annot-layer') && tool === 'Rectangle') return; // handled by the layer
      select(null, null);
    },
    true,
  );

  window.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (e.key === 'Escape') {
      if (drawing) {
        const page = drawing.page;
        drawing = null;
        renderLayer(page);
      } else if (selected) {
        select(null, null);
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !typing) {
      e.preventDefault();
      deleteSelected();
    }
  });

  return {
    attachPage,
    setTool(name) {
      tool = name;
      document.body.classList.toggle('tool-rectangle', name === 'Rectangle');
    },
    serialize() {
      const out = {};
      for (const [page, arr] of shapes) {
        if (arr.length) out[page] = arr.map((s) => ({ ...s }));
      }
      return out;
    },
    load(data) {
      shapes.clear();
      nextId = 1;
      if (!data || typeof data !== 'object') return;
      const color = (c) => (c === 'none' || /^#[0-9a-f]{6}$/i.test(c) ? c : 'none');
      for (const [page, arr] of Object.entries(data)) {
        if (!Array.isArray(arr)) continue;
        const clean = arr
          .map((s) => ({
            x: Number(s.x), y: Number(s.y), w: Number(s.w), h: Number(s.h),
            fill: color(s.fill), stroke: color(s.stroke), strokeWidth: Number(s.strokeWidth) || 1,
          }))
          .filter((s) => [s.x, s.y, s.w, s.h].every(Number.isFinite) && s.w > 0 && s.h > 0)
          .map((s) => ({ id: nextId++, ...s }));
        shapes.set(Number(page), clean);
      }
    },
    deselect() {
      select(null, null);
    },
    clear() {
      layers.clear();
      shapes.clear();
      selected = null;
      drawing = null;
      closePopover();
    },
    closePopover,
  };
}
