// Fonts used by the text tool. The same TTF files are shown on screen (@font-face)
// and embedded in the downloaded PDF, so the text looks the same in both.
// All three families cover Vietnamese.

export const FONT_FAMILIES = [
  { key: 'sans', label: 'Roboto', file: 'Roboto', css: 'PDFS Sans', fallback: 'Arial, sans-serif' },
  { key: 'serif', label: 'Noto Serif', file: 'NotoSerif', css: 'PDFS Serif', fallback: 'Georgia, serif' },
  { key: 'mono', label: 'Roboto Mono', file: 'RobotoMono', css: 'PDFS Mono', fallback: 'monospace' },
];

export const FONT_WEIGHTS = [
  { value: 300, label: 'Light' },
  { value: 400, label: 'Regular' },
  { value: 500, label: 'Medium' },
  { value: 700, label: 'Bold' },
];

const base = import.meta.env.BASE_URL || '/';

export function familyOf(key) {
  return FONT_FAMILIES.find((f) => f.key === key) || FONT_FAMILIES[0];
}

export function cssFamily(key) {
  const f = familyOf(key);
  return `'${f.css}', ${f.fallback}`;
}

export function fontUrl(key, weight) {
  const w = FONT_WEIGHTS.some((x) => x.value === weight) ? weight : 400;
  return `${base}fonts/${familyOf(key).file}-${w}.ttf`;
}

export function installFontFaces() {
  const css = FONT_FAMILIES.flatMap((f) =>
    FONT_WEIGHTS.map(
      (w) =>
        `@font-face{font-family:'${f.css}';font-style:normal;font-weight:${w.value};font-display:swap;src:url('${fontUrl(f.key, w.value)}') format('truetype');}`,
    ),
  ).join('\n');
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
}

const cache = new Map();
export function fetchFont(key, weight) {
  const url = fontUrl(key, weight);
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(`Font ${url}: ${r.status}`);
        return r.arrayBuffer();
      }).catch((err) => {
        cache.delete(url);
        throw err;
      }),
    );
  }
  return cache.get(url);
}
