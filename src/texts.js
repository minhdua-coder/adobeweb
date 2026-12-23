// Text boxes placed on top of PDF pages.
// Positions and sizes are in PDF points (scale 1, top-left origin of the shown page);
// the page element carries --scale so text follows the zoom without re-layout here.

import { FONT_FAMILIES, FONT_WEIGHTS, cssFamily } from './fonts.js';

const COLORS = ['#000000', '#5c5c5c', '#ffffff', '#e34850', '#f29423', '#f5d30f', '#2d9d78', '#2b6fd6', '#8e4ec6'];
const SIZE_MIN = 4;
const SIZE_MAX = 200;
const LS_MIN = -5;
const LS_MAX = 50;
const LH_MIN = 0.8;
const LH_MAX = 4;

const DEFAULT_STYLE = {
  font: 'sans',
  weight: 400,
  size: 14,
  color: '#000000',
  letterSpacing: 0, // points added after each character
  lineHeight: 1.2, // times the font size
};

const STYLE_KEYS = Object.keys(DEFAULT_STYLE);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, step) => Math.round(v / step) * step;
const fmt = (v) => String(Math.round(v * 100) / 100);

const supportsPlainText = (() => {
  const d = document.createElement('div');
  try {
    d.contentEditable = 'plaintext-only';
  } catch {
    return false;
  }
  return d.contentEditable === 'plaintext-only';
})();

function sanitize(t) {
  const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    id: n(t.id, 0),
    x: n(t.x, 0),
    y: n(t.y, 0),
    text: typeof t.text === 'string' ? t.text : '',
    font: FONT_FAMILIES.some((f) => f.key === t.font) ? t.font : DEFAULT_STYLE.font,
    weight: FONT_WEIGHTS.some((w) => w.value === Number(t.weight)) ? Number(t.weight) : DEFAULT_STYLE.weight,
    size: clamp(n(t.size, DEFAULT_STYLE.size), SIZE_MIN, SIZE_MAX),
    color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : DEFAULT_STYLE.color,
    letterSpacing: clamp(n(t.letterSpacing, 0), LS_MIN, LS_MAX),
    lineHeight: clamp(n(t.lineHeight, DEFAULT_STYLE.lineHeight), LH_MIN, LH_MAX),
  };
}

function sizeStep(size, dir) {
  const step = size < 12 ? 1 : size < 24 ? 2 : size < 48 ? 4 : 8;
  return clamp(size + dir * step, SIZE_MIN, SIZE_MAX);
}

export function createTexts({ onChange = () => {}, onSelect = () => {} } = {}) {
  const layers = new Map(); // page -> { el, viewport }
  const texts = new Map(); // page -> text[]
  const boxes = new Map(); // `${page}:${id}` -> element
  let tool = 'Select';
  let selected = null; // { page, id }
  let dragging = null;
  let nextId = 1;
  let lastStyle = { ...DEFAULT_STYLE };

  /* ---------- Format bar (shown above the selected box) ---------- */
  const pop = buildPopover();
  document.body.appendChild(pop);

  function buildPopover() {
    const el = document.createElement('div');
    el.className = 'text-pop';
    el.hidden = true;
    el.setAttribute('role', 'toolbar');
    el.setAttribute('aria-label', 'Text format');
    el.innerHTML = `
      <div class="tp-row">
        <select class="tp-font" title="Font">
          ${FONT_FAMILIES.map((f) => `<option value="${f.key}" style="font-family:${cssFamily(f.key)}">${f.label}</option>`).join('')}
        </select>
        <select class="tp-weight" title="Font weight">
          ${FONT_WEIGHTS.map((w) => `<option value="${w.value}">${w.label}</option>`).join('')}
        </select>
        <button type="button" class="tp-btn tp-bold" title="Bold">B</button>
      </div>
      <div class="tp-row">
        <span class="tp-label">Size</span>
        <button type="button" class="tp-btn" data-step="size:-1" title="Smaller text">A−</button>
        <input class="tp-num tp-size" type="number" min="${SIZE_MIN}" max="${SIZE_MAX}" step="1" title="Font size (pt)" />
        <button type="button" class="tp-btn" data-step="size:1" title="Larger text">A+</button>
        <span class="tp-sep"></span>
        <label class="tp-color" title="Text color"><input type="color" /><span class="tp-color-chip"></span></label>
      </div>
      <div class="tp-row tp-swatches">
        ${COLORS.map((c) => `<button type="button" class="tp-swatch" data-color="${c}" title="${c}" style="background:${c}"></button>`).join('')}
      </div>
      <div class="tp-row">
        <span class="tp-label" title="Space between letters (pt)">Letter spacing</span>
        <button type="button" class="tp-btn sm" data-step="letterSpacing:-1">−</button>
        <input class="tp-num tp-ls" type="number" min="${LS_MIN}" max="${LS_MAX}" step="0.5" title="Letter spacing (pt)" />
        <button type="button" class="tp-btn sm" data-step="letterSpacing:1">+</button>
      </div>
      <div class="tp-row">
        <span class="tp-label" title="Space between lines (times the font size)">Line spacing</span>
        <button type="button" class="tp-btn sm" data-step="lineHeight:-1">−</button>
        <input class="tp-num tp-lh" type="number" min="${LH_MIN}" max="${LH_MAX}" step="0.1" title="Line spacing (× font size)" />
        <button type="button" class="tp-btn sm" data-step="lineHeight:1">+</button>
      </div>
      <div class="tp-foot"><button type="button" class="tp-delete">Delete text</button></div>`;

    // Buttons should not take focus away from the text being edited.
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });

    el.addEventListener('click', (e) => {
      const t = getSelected();
      if (!t) return;
      const stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        const [key, d] = stepBtn.dataset.step.split(':');
        const dir = Number(d);
        if (key === 'size') update({ size: sizeStep(t.size, dir) });
        if (key === 'letterSpacing') update({ letterSpacing: clamp(round(t.letterSpacing + dir * 0.5, 0.5), LS_MIN, LS_MAX) });
        if (key === 'lineHeight') update({ lineHeight: clamp(round(t.lineHeight + dir * 0.1, 0.1), LH_MIN, LH_MAX) });
        return;
      }
      const sw = e.target.closest('.tp-swatch');
      if (sw) return update({ color: sw.dataset.color });
      if (e.target.closest('.tp-bold')) return update({ weight: t.weight >= 600 ? 400 : 700 });
      if (e.target.closest('.tp-delete')) deleteSelected();
    });

    el.addEventListener('change', (e) => {
      const t = getSelected();
      if (!t) return;
      if (e.target.matches('.tp-font')) update({ font: e.target.value });
      else if (e.target.matches('.tp-weight')) update({ weight: Number(e.target.value) });
      else if (e.target.matches('.tp-num')) commitNumber(e.target);
    });

    el.addEventListener('input', (e) => {
      if (e.target.matches('.tp-color input')) update({ color: e.target.value });
      else if (e.target.matches('.tp-num') && e.target.value !== '' && Number.isFinite(e.target.valueAsNumber)) {
        commitNumber(e.target, true);
      }
    });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('.tp-num')) {
        commitNumber(e.target);
        focusSelected();
      }
      if (e.key === 'Escape') focusSelected();
    });
    return el;
  }

  function commitNumber(input, live = false) {
    const v = input.valueAsNumber;
    const t = getSelected();
    if (!t) return;
    if (!Number.isFinite(v)) {
      if (!live) syncPopover();
      return;
    }
    if (input.matches('.tp-size')) {
      if (live && (v < SIZE_MIN || v > SIZE_MAX)) return;
      update({ size: clamp(v, SIZE_MIN, SIZE_MAX) }, live);
    } else if (input.matches('.tp-ls')) {
      update({ letterSpacing: clamp(v, LS_MIN, LS_MAX) }, live);
    } else if (input.matches('.tp-lh')) {
      if (live && v < LH_MIN) return;
      update({ lineHeight: clamp(v, LH_MIN, LH_MAX) }, live);
    }
  }

  function syncPopover(skipFocused = true) {
    const t = getSelected();
    if (!t) return;
    const setVal = (sel, v) => {
      const input = pop.querySelector(sel);
      if (skipFocused && document.activeElement === input) return;
      input.value = v;
    };
    setVal('.tp-font', t.font);
    setVal('.tp-weight', String(t.weight));
    setVal('.tp-size', fmt(t.size));
    setVal('.tp-ls', fmt(t.letterSpacing));
    setVal('.tp-lh', fmt(t.lineHeight));
    pop.querySelector('.tp-bold').classList.toggle('active', t.weight >= 600);
    pop.querySelector('.tp-color input').value = t.color;
    pop.querySelector('.tp-color-chip').style.background = t.color;
    pop.querySelectorAll('.tp-swatch').forEach((b) =>
      b.classList.toggle('active', b.dataset.color.toLowerCase() === t.color.toLowerCase()),
    );
  }

  function positionPopover() {
    if (pop.hidden || !selected) return;
    const box = boxes.get(key(selected.page, selected.id));
    if (!box) return;
    const r = box.getBoundingClientRect();
    const viewer = box.closest('.viewer');
    const vr = viewer ? viewer.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const { width, height } = pop.getBoundingClientRect();
    const margin = 8;
    let left = clamp(r.left, margin, window.innerWidth - width - margin);
    let top = r.top - height - 10;
    if (top < Math.max(margin, vr.top - 40)) top = r.bottom + 10;
    if (top + height > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - height - margin);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    // Hide the bar while its box is scrolled out of view.
    pop.classList.toggle('offscreen', r.bottom < vr.top || r.top > vr.bottom);
  }

  function openPopover() {
    syncPopover(false);
    pop.hidden = false;
    positionPopover();
  }

  function closePopover() {
    pop.hidden = true;
  }

  /* ---------- Data ---------- */
  const key = (page, id) => `${page}:${id}`;

  function list(page) {
    if (!texts.has(page)) texts.set(page, []);
    return texts.get(page);
  }

  function getSelected() {
    if (!selected) return null;
    return list(selected.page).find((t) => t.id === selected.id) || null;
  }

  function update(patch, live = false) {
    const t = getSelected();
    if (!t) return;
    Object.assign(t, patch);
    for (const k of STYLE_KEYS) lastStyle[k] = t[k];
    applyBox(boxes.get(key(selected.page, t.id)), t);
    syncPopover(true);
    positionPopover();
    onChange();
    if (!live) focusSelected();
  }

  function focusSelected() {
    const box = selected && boxes.get(key(selected.page, selected.id));
    const ed = box?.querySelector('.tbox-text');
    if (ed && document.activeElement !== ed) ed.focus({ preventScroll: true });
  }

  function removeText(page, id) {
    const arr = list(page);
    const i = arr.findIndex((t) => t.id === id);
    if (i >= 0) arr.splice(i, 1);
    boxes.get(key(page, id))?.remove();
    boxes.delete(key(page, id));
  }

  function deleteSelected() {
    if (!selected) return;
    const { page, id } = selected;
    selected = null;
    closePopover();
    removeText(page, id);
    onChange();
  }

  function select(page, id, { focus = true } = {}) {
    if (selected && selected.page === page && selected.id === id) {
      if (focus) focusSelected();
      return;
    }
    deselect();
    selected = { page, id };
    boxes.get(key(page, id))?.classList.add('selected');
    onSelect();
    openPopover();
    if (focus) focusSelected();
  }

  function deselect() {
    if (!selected) return;
    const { page, id } = selected;
    selected = null;
    closePopover();
    const box = boxes.get(key(page, id));
    box?.classList.remove('selected');
    const ed = box?.querySelector('.tbox-text');
    if (ed && document.activeElement === ed) ed.blur();
    const t = list(page).find((x) => x.id === id);
    if (t && !t.text.trim()) {
      removeText(page, id);
      onChange();
    }
  }

  /* ---------- DOM ---------- */
  function applyBox(box, t) {
    if (!box) return;
    const { viewport } = layers.get(Number(box.dataset.page)) || {};
    if (viewport) {
      box.style.left = `${(t.x / viewport.width) * 100}%`;
      box.style.top = `${(t.y / viewport.height) * 100}%`;
    }
    const ed = box.querySelector('.tbox-text');
    ed.style.setProperty('--fs', t.size);
    ed.style.setProperty('--ls', t.letterSpacing);
    ed.style.setProperty('--lh', t.lineHeight);
    ed.style.fontFamily = cssFamily(t.font);
    ed.style.fontWeight = String(t.weight);
    ed.style.color = t.color;
  }

  function readText(ed) {
    let s = ed.innerText.replace(/\u00a0/g, ' ').replace(/\r/g, '');
    // A trailing line break is kept by the editor only as a placeholder.
    if (s.endsWith('\n') && !ed.textContent.endsWith('\n')) s = s.slice(0, -1);
    return s;
  }

  function makeBox(page, t) {
    const box = document.createElement('div');
    box.className = 'tbox';
    box.dataset.page = String(page);
    box.dataset.id = String(t.id);
    const ed = document.createElement('div');
    ed.className = 'tbox-text';
    ed.contentEditable = supportsPlainText ? 'plaintext-only' : 'true';
    ed.spellcheck = false;
    ed.setAttribute('role', 'textbox');
    ed.setAttribute('aria-multiline', 'true');
    ed.textContent = t.text;
    const grip = document.createElement('span');
    grip.className = 'tbox-grip';
    grip.title = 'Drag to move';
    box.append(ed, grip);
    applyBox(box, t);

    ed.addEventListener('focus', () => select(page, t.id, { focus: false }));
    ed.addEventListener('input', () => {
      t.text = readText(ed);
      positionPopover();
      onChange();
    });
    if (!supportsPlainText) {
      ed.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = e.clipboardData?.getData('text/plain') || '';
        document.execCommand('insertText', false, text);
      });
      ed.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.execCommand('insertText', false, '\n');
        }
      });
    }
    ed.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        deselect();
      }
    });

    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      select(page, t.id, { focus: false });
      const layer = layers.get(page);
      const r = layer.el.getBoundingClientRect();
      dragging = {
        page,
        t,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        x0: t.x,
        y0: t.y,
        kx: layer.viewport.width / r.width,
        ky: layer.viewport.height / r.height,
        moved: false,
      };
      grip.setPointerCapture(e.pointerId);
      box.classList.add('dragging');
    });
    grip.addEventListener('pointermove', (e) => {
      if (!dragging || dragging.t !== t || e.pointerId !== dragging.pointerId) return;
      const { viewport } = layers.get(page);
      t.x = clamp(dragging.x0 + (e.clientX - dragging.startX) * dragging.kx, -t.size, viewport.width - 4);
      t.y = clamp(dragging.y0 + (e.clientY - dragging.startY) * dragging.ky, -t.size, viewport.height - 4);
      dragging.moved = true;
      applyBox(box, t);
      positionPopover();
    });
    const endDrag = (e) => {
      if (!dragging || dragging.t !== t || e.pointerId !== dragging.pointerId) return;
      const moved = dragging.moved;
      dragging = null;
      box.classList.remove('dragging');
      if (moved) onChange();
      focusSelected();
    };
    grip.addEventListener('pointerup', endDrag);
    grip.addEventListener('pointercancel', endDrag);

    boxes.set(key(page, t.id), box);
    return box;
  }

  function attachPage(pageEl, page, viewport) {
    const el = document.createElement('div');
    el.className = 'text-layer';
    pageEl.appendChild(el);
    layers.set(page, { el, viewport });
    for (const t of list(page)) el.appendChild(makeBox(page, t));

    el.addEventListener('pointerdown', (e) => {
      if (tool !== 'Text' || e.button !== 0 || e.target !== el) return;
      e.preventDefault();
      if (selected) {
        // First click outside finishes the current box; the next one adds a new box.
        deselect();
        return;
      }
      const r = el.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * viewport.width;
      const py = ((e.clientY - r.top) / r.height) * viewport.height;
      const t = sanitize({
        ...lastStyle,
        id: nextId++,
        x: px,
        y: py - (lastStyle.size * lastStyle.lineHeight) / 2, // caret centred on the click
        text: '',
      });
      list(page).push(t);
      el.appendChild(makeBox(page, t));
      select(page, t.id);
      setTimeout(focusSelected, 0); // after the browser's own pointer handling
    });
  }

  /* ---------- Global listeners ---------- */
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!selected) return;
      if (e.target.closest('.text-pop') || e.target.closest('.tbox')) return;
      // A click on an empty spot of a text layer is handled by the layer itself.
      if (tool === 'Text' && e.target.closest('.text-layer')) return;
      deselect();
    },
    true,
  );

  return {
    attachPage,
    setTool(name) {
      tool = name;
      document.body.classList.toggle('tool-text', name === 'Text');
      if (name !== 'Text' && selected) deselect();
    },
    serialize() {
      const out = {};
      for (const [page, arr] of texts) {
        const keep = arr.filter((t) => t.text.trim());
        if (keep.length) out[page] = keep.map((t) => ({ ...t }));
      }
      return out;
    },
    load(data) {
      texts.clear();
      boxes.clear();
      nextId = 1;
      if (!data || typeof data !== 'object') return;
      for (const [page, arr] of Object.entries(data)) {
        if (!Array.isArray(arr)) continue;
        const clean = arr.map(sanitize).filter((t) => t.text.trim());
        for (const t of clean) {
          if (!t.id || clean.filter((x) => x.id === t.id).length > 1) t.id = 0;
        }
        texts.set(Number(page), clean);
        for (const t of clean) nextId = Math.max(nextId, t.id + 1);
      }
      for (const arr of texts.values()) for (const t of arr) if (!t.id) t.id = nextId++;
    },
    clear() {
      layers.clear();
      texts.clear();
      boxes.clear();
      selected = null;
      dragging = null;
      closePopover();
    },
    deselect,
    refresh: positionPopover,
    closePopover,
  };
}
