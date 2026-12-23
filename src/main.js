import './style.css';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { icons } from './icons.js';
import { panels } from './panels.js';
import { createShapes } from './shapes.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const app = $('#app');
const workspace = $('.workspace');
const viewer = $('#viewer');
const docArea = $('#docArea');
const fileInput = $('#fileInput');
const loading = $('#loading');
const toastEl = $('#toast');
const pageInput = $('#pageInput');
const pageCountEl = $('#pageCount');
const pageSizeEl = $('#pageSize');
const zoomSelect = $('#zoomSelect');
const docTabName = $('#docTabName');

const shapes = createShapes();

const DEFAULT_TITLE = 'Welcome to PDF Studio';
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

const state = {
  pdf: null,
  loadingTask: null,
  pages: [], // { el, canvas, page, baseViewport, renderedScale, renderTask }
  zoom: 'fit', // 'fit' or number
  scale: 1,
  observer: null,
  currentPage: 0,
};

/* ---------------- Icons ---------------- */
function paintIcons(root = document) {
  $$('i[data-icon]', root).forEach((el) => {
    const svg = icons[el.dataset.icon];
    if (svg && !el.firstChild) el.innerHTML = svg;
  });
}

/* ---------------- Toast ---------------- */
let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}
const comingSoon = (name) => toast(`${name} — coming soon`);

/* ---------------- Side panel (tabs) ---------------- */
function renderPanel(key) {
  const panel = panels[key];
  $('#panelTitle').textContent = panel.title;
  $('#panelFootText').textContent = panel.foot;
  const body = $('#panelBody');
  body.innerHTML = '';

  for (const section of panel.sections) {
    if (section.title) {
      const h = document.createElement('div');
      h.className = 'section-title';
      h.textContent = section.title;
      body.appendChild(h);
    }
    if (section.type === 'icons') {
      const row = document.createElement('div');
      row.className = 'icon-row';
      for (const t of section.items) {
        row.insertAdjacentHTML(
          'beforeend',
          `<button class="ab-btn icon-only" data-tool="${t.name}" title="${t.name}"><i data-icon="${t.icon}"></i></button>`,
        );
      }
      body.appendChild(row);
    } else if (section.type === 'grid') {
      const grid = document.createElement('div');
      grid.className = 'tool-grid';
      for (const t of section.items) {
        grid.insertAdjacentHTML(
          'beforeend',
          `<button class="tool-card" data-tool="${t.name}"><i data-icon="${t.icon}"></i><span>${t.name}</span></button>`,
        );
      }
      body.appendChild(grid);
    } else {
      for (const t of section.items) {
        body.insertAdjacentHTML(
          'beforeend',
          `<button class="tool-item" data-tool="${t.name}"><i data-icon="${t.icon}"></i><span>${t.name}</span>${
            t.menu ? '<span class="has-menu"></span>' : ''
          }</button>`,
        );
      }
    }
    if (section.more) {
      body.insertAdjacentHTML('beforeend', `<button class="link-btn" data-tool="More tools">More</button>`);
    }
  }
  paintIcons(body);
}

function selectTab(key) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === key));
  renderPanel(key);
  workspace.classList.remove('panel-closed');
  workspace.classList.add('panel-open');
}

/* ---------------- PDF loading ---------------- */
async function openFile(file) {
  if (!file) return;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf) {
    toast('Please choose a PDF file');
    return;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  await openPdf(data, file.name);
}

async function openPdf(data, name) {
  await closeDocument();
  loading.hidden = false;
  try {
    state.loadingTask = pdfjsLib.getDocument({ data });
    state.pdf = await state.loadingTask.promise;
    docTabName.textContent = name;
    document.title = `${name} — PDF Studio`;
    app.classList.add('has-doc');
    await buildPages();
  } catch (err) {
    console.error(err);
    const msg = err?.name === 'PasswordException'
      ? 'This PDF is password protected'
      : 'Could not open this PDF';
    toast(msg);
    await closeDocument();
  } finally {
    loading.hidden = true;
  }
}

async function closeDocument() {
  state.observer?.disconnect();
  state.observer = null;
  for (const p of state.pages) p.renderTask?.cancel();
  state.pages = [];
  shapes.clear();
  viewer.innerHTML = '';
  if (state.pdf) {
    await state.pdf.destroy().catch(() => {});
  } else if (state.loadingTask) {
    await state.loadingTask.destroy().catch(() => {});
  }
  state.pdf = null;
  state.loadingTask = null;
  state.currentPage = 0;
  app.classList.remove('has-doc');
  docTabName.textContent = DEFAULT_TITLE;
  document.title = 'PDF Studio';
  pageInput.value = '0';
  pageCountEl.textContent = '0';
  pageSizeEl.textContent = '–';
}

async function buildPages() {
  const { pdf } = state;
  pageCountEl.textContent = pdf.numPages;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    const el = document.createElement('div');
    el.className = 'page';
    el.dataset.page = String(i);
    const canvas = document.createElement('canvas');
    const label = document.createElement('span');
    label.className = 'page-label';
    label.textContent = `${i}`;
    el.append(canvas, label);
    shapes.attachPage(el, i, baseViewport);
    viewer.appendChild(el);
    state.pages.push({ el, canvas, page, baseViewport, renderedScale: 0, renderTask: null });
  }

  computeScale();
  layoutPages();
  observePages();
  setCurrentPage(1);
  viewer.scrollTop = 0;
}

function computeScale() {
  if (!state.pages.length) return;
  if (state.zoom === 'fit') {
    const first = state.pages[0].baseViewport;
    const available = viewer.clientWidth - 48 - 16; // padding + scrollbar room
    state.scale = Math.max(0.25, Math.min(4, available / first.width));
  } else {
    state.scale = state.zoom;
  }
}

function layoutPages() {
  for (const p of state.pages) {
    const w = Math.floor(p.baseViewport.width * state.scale);
    const h = Math.floor(p.baseViewport.height * state.scale);
    p.el.style.width = `${w}px`;
    p.el.style.height = `${h}px`;
  }
  syncZoomSelect();
}

function observePages() {
  state.observer?.disconnect();
  state.observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const idx = Number(entry.target.dataset.page) - 1;
        renderPage(state.pages[idx]);
      }
    },
    { root: viewer, rootMargin: '600px 0px' },
  );
  state.pages.forEach((p) => state.observer.observe(p.el));
}

async function renderPage(p) {
  if (!p || p.renderedScale === state.scale) return;
  p.renderTask?.cancel();
  const scale = state.scale;
  const dpr = window.devicePixelRatio || 1;
  const viewport = p.page.getViewport({ scale: scale * dpr });
  const canvas = p.canvas;
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  p.renderTask = p.page.render({ canvasContext: ctx, viewport });
  try {
    await p.renderTask.promise;
    p.renderedScale = scale;
  } catch (err) {
    if (err?.name !== 'RenderingCancelledException') console.error(err);
  } finally {
    p.renderTask = null;
  }
}

function rerenderVisible() {
  for (const p of state.pages) p.renderedScale = 0;
  observePages(); // re-triggers intersection callbacks for visible pages
}

/* ---------------- Zoom ---------------- */
function setZoom(zoom) {
  if (!state.pages.length) return;
  shapes.closePopover();
  const anchor = state.currentPage || 1;
  state.zoom = zoom;
  computeScale();
  layoutPages();
  scrollToPage(anchor, false);
  rerenderVisible();
}

function stepZoom(dir) {
  const cur = state.scale;
  const next = dir > 0
    ? ZOOM_STEPS.find((z) => z > cur + 0.001) ?? ZOOM_STEPS.at(-1)
    : [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.001) ?? ZOOM_STEPS[0];
  setZoom(next);
}

function syncZoomSelect() {
  const label = `${Math.round(state.scale * 100)}%`;
  let custom = $('option[data-custom]', zoomSelect);
  if (state.zoom === 'fit') {
    zoomSelect.value = 'fit';
    custom?.remove();
    return;
  }
  const match = $$('option', zoomSelect).find((o) => Number(o.value) === state.zoom);
  if (match) {
    custom?.remove();
    zoomSelect.value = match.value;
  } else {
    if (!custom) {
      custom = document.createElement('option');
      custom.dataset.custom = '1';
      zoomSelect.appendChild(custom);
    }
    custom.value = String(state.zoom);
    custom.textContent = label;
    zoomSelect.value = custom.value;
  }
}

/* ---------------- Page navigation ---------------- */
function setCurrentPage(n) {
  if (!state.pages.length) return;
  state.currentPage = n;
  pageInput.value = String(n);
  const vp = state.pages[n - 1].baseViewport;
  // PDF units are points (1/72 in)
  pageSizeEl.textContent = `${(vp.width / 72).toFixed(2)} x ${(vp.height / 72).toFixed(2)} in`;
}

function scrollToPage(n, smooth = true) {
  const p = state.pages[n - 1];
  if (!p) return;
  viewer.scrollTo({ top: p.el.offsetTop - 16, behavior: smooth ? 'smooth' : 'auto' });
  setCurrentPage(n);
}

function updateCurrentFromScroll() {
  if (!state.pages.length) return;
  const mid = viewer.scrollTop + viewer.clientHeight / 3;
  let current = 1;
  for (const p of state.pages) {
    if (p.el.offsetTop <= mid) current = Number(p.el.dataset.page);
    else break;
  }
  if (current !== state.currentPage) setCurrentPage(current);
}

/* ---------------- Events ---------------- */
function bindEvents() {
  // Any inert tool: show its name
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tool]');
    if (btn) comingSoon(btn.dataset.tool);
  });

  // Tool rail: switch the active tool
  $('#rail').addEventListener('click', (e) => {
    const btn = e.target.closest('.rail-btn');
    if (!btn) return;
    $$('.rail-btn').forEach((b) => b.classList.toggle('active', b === btn));
    const name = btn.dataset.rail;
    shapes.setTool(name);
    if (name === 'Rectangle') {
      toast(state.pages.length ? 'Drag on a page to draw a rectangle' : 'Open a PDF, then drag on a page to draw');
    } else if (name !== 'Select') {
      comingSoon(name);
    }
  });

  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) selectTab(tab.dataset.tab);
  });

  $('#closePanelBtn').addEventListener('click', () => {
    workspace.classList.add('panel-closed');
    workspace.classList.remove('panel-open');
  });

  $('#openBtn').addEventListener('click', () => fileInput.click());
  $('#openBtnTop').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    openFile(fileInput.files[0]);
    fileInput.value = '';
  });

  $('#closeDocBtn').addEventListener('click', () => closeDocument());
  $('#homeBtn').addEventListener('click', () => closeDocument());

  // Drag and drop anywhere on the document area
  let dragDepth = 0;
  docArea.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    docArea.classList.add('dragging');
  });
  docArea.addEventListener('dragover', (e) => e.preventDefault());
  docArea.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) docArea.classList.remove('dragging');
  });
  docArea.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    docArea.classList.remove('dragging');
    openFile(e.dataTransfer?.files?.[0]);
  });
  // Avoid the browser opening a dropped file elsewhere on the page
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  // Zoom
  $('#zoomIn').addEventListener('click', () => stepZoom(1));
  $('#zoomOut').addEventListener('click', () => stepZoom(-1));
  zoomSelect.addEventListener('change', () => {
    const v = zoomSelect.value;
    setZoom(v === 'fit' ? 'fit' : Number(v));
  });
  viewer.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey || !state.pages.length) return;
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );

  // Paging
  viewer.addEventListener('scroll', () => {
    shapes.closePopover();
    requestAnimationFrame(updateCurrentFromScroll);
  });
  $('#prevPage').addEventListener('click', () => scrollToPage(Math.max(1, state.currentPage - 1)));
  $('#nextPage').addEventListener('click', () =>
    scrollToPage(Math.min(state.pages.length, state.currentPage + 1)),
  );
  pageInput.addEventListener('change', () => {
    const n = parseInt(pageInput.value, 10);
    if (n >= 1 && n <= state.pages.length) scrollToPage(n);
    else pageInput.value = String(state.currentPage);
  });

  // Search box: tools only for now
  $('#findInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) comingSoon(`Find "${e.target.value.trim()}"`);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      fileInput.click();
    } else if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      stepZoom(1);
    } else if (mod && e.key === '-') {
      e.preventDefault();
      stepZoom(-1);
    }
  });

  // Keep "fit width" in sync with the window
  let resizeTimer;
  new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.zoom === 'fit' && state.pages.length) setZoom('fit');
    }, 150);
  }).observe(viewer);
}

/* ---------------- Init ---------------- */
paintIcons();
selectTab('edit');
if (window.matchMedia('(max-width: 900px)').matches) {
  workspace.classList.remove('panel-open');
  workspace.classList.add('panel-closed');
}
bindEvents();

