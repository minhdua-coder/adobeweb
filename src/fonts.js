// Fonts used by the text tool. The same TTF files are shown on screen (@font-face)
// and embedded in the downloaded PDF, so the text looks the same in both.
// Every family here covers Vietnamese (checked glyph by glyph).

export const FONT_FAMILIES = [
  { key: 'sans', label: 'Roboto', file: 'Roboto', css: 'PDFS Sans', fallback: 'Arial, sans-serif' },
  { key: 'serif', label: 'Noto Serif', file: 'NotoSerif', css: 'PDFS Serif', fallback: 'Georgia, serif' },
  { key: 'mono', label: 'Roboto Mono', file: 'RobotoMono', css: 'PDFS Mono', fallback: 'monospace' },
  // Handwriting
  { key: 'script', label: 'Charm (handwriting)', file: 'Charm', css: 'PDFS Script', fallback: 'cursive', weights: [400, 700] },
  { key: 'hand', label: 'Mali (handwriting)', file: 'Mali', css: 'PDFS Hand', fallback: 'cursive' },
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

const ALL_WEIGHTS = [300, 400, 500, 700];
const weightsOf = (f) => f.weights || ALL_WEIGHTS;

// Nearest weight the family has (a missing Light falls back to Regular), the same
// choice the browser makes on screen, so the PDF matches what is shown.
export function resolveWeight(key, weight) {
  const ws = weightsOf(familyOf(key));
  const want = Number(weight) || 400;
  if (ws.includes(want)) return want;
  // CSS font matching rules
  if (want >= 400 && want <= 500) {
    return ws.find((w) => w >= want && w <= 500) ?? ws.filter((w) => w < want).at(-1) ?? ws.find((w) => w > 500);
  }
  if (want < 400) return ws.filter((w) => w <= want).at(-1) ?? ws[0];
  return ws.find((w) => w >= want) ?? ws.at(-1);
}

export function fontUrl(key, weight) {
  return `${base}fonts/${familyOf(key).file}-${resolveWeight(key, weight)}.ttf`;
}

export function installFontFaces() {
  const css = FONT_FAMILIES.flatMap((f) =>
    weightsOf(f).map(
      (w) =>
        `@font-face{font-family:'${f.css}';font-style:normal;font-weight:${w};font-display:swap;src:url('${fontUrl(f.key, w)}') format('truetype');}`,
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
