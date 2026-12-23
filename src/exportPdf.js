// Writes rectangles, freehand drawings and text boxes into the PDF with pdf-lib.
// Annotation coordinates are page points at scale 1 measured from the top-left
// of the page as shown (after /Rotate), the same space pdf.js uses on screen.

function hexToRgb(rgb, hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return rgb(0, 0, 0);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// Maps a point on the shown page to PDF user space.
function pageMapper(page) {
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  const { x: x0, y: y0, width: w, height: h } = page.getCropBox();
  const map = (vx, vy) => {
    switch (rot) {
      case 90: return [x0 + vy, y0 + vx];
      case 180: return [x0 + w - vx, y0 + vy];
      case 270: return [x0 + w - vy, y0 + h - vx];
      default: return [x0 + vx, y0 + h - vy];
    }
  };
  return { map, rot };
}

/**
 * @param {Uint8Array} bytes original PDF
 * @param {{shapes: Record<string, any[]>, texts: Record<string, any[]>}} annots
 * @param {(font: string, weight: number) => Promise<ArrayBuffer>} loadFont
 */
export async function exportPdf(bytes, annots, loadFont) {
  const lib = await import('pdf-lib');
  const { PDFDocument, rgb, degrees, pushGraphicsState, popGraphicsState, setCharacterSpacing } = lib;
  const { moveTo, lineTo, appendBezierCurve, stroke, setLineWidth, setLineCap, setLineJoin, setStrokingRgbColor } = lib;
  const { LineCapStyle, LineJoinStyle } = lib;
  const { inkSegments } = await import('./ink.js');
  const fontkit = (await import('@pdf-lib/fontkit')).default;

  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  doc.registerFontkit(fontkit);
  const pages = doc.getPages();

  const fonts = new Map();
  const getFont = async (key, weight) => {
    const id = `${key}-${weight}`;
    if (!fonts.has(id)) {
      fonts.set(
        id,
        loadFont(key, weight).then((data) =>
          doc.embedFont(data, { subset: false, features: { liga: false, kern: false } }),
        ),
      );
    }
    return fonts.get(id);
  };

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pageNo = String(i + 1);
    const { map, rot } = pageMapper(page);

    for (const s of annots.shapes?.[pageNo] || []) {
      const hasFill = s.fill && s.fill !== 'none';
      const hasLine = s.stroke && s.stroke !== 'none' && s.strokeWidth > 0;
      if (!hasFill && !hasLine) continue;
      const pts = [map(s.x, s.y), map(s.x + s.w, s.y + s.h)];
      const opts = {
        x: Math.min(pts[0][0], pts[1][0]),
        y: Math.min(pts[0][1], pts[1][1]),
        width: Math.abs(pts[1][0] - pts[0][0]),
        height: Math.abs(pts[1][1] - pts[0][1]),
      };
      if (hasFill) opts.color = hexToRgb(rgb, s.fill);
      if (hasLine) {
        opts.borderColor = hexToRgb(rgb, s.stroke);
        opts.borderWidth = s.strokeWidth;
      }
      page.drawRectangle(opts);
    }

    // Freehand drawings: the same smoothed path as on screen, as vector lines
    for (const s of annots.ink?.[pageNo] || []) {
      if (!s.points?.length || !(s.width > 0)) continue;
      const c = hexToRgb(rgb, s.color);
      const ops = [
        pushGraphicsState(),
        setStrokingRgbColor(c.red, c.green, c.blue),
        setLineWidth(s.width),
        setLineCap(LineCapStyle.Round),
        setLineJoin(LineJoinStyle.Round),
      ];
      let cur = [0, 0];
      for (const [cmd, ...v] of inkSegments(s.points)) {
        if (cmd === 'M' || cmd === 'L') {
          cur = map(v[0], v[1]);
          ops.push(cmd === 'M' ? moveTo(...cur) : lineTo(...cur));
        } else {
          // Quadratic to cubic: PDF has no quadratic curve operator
          const q = map(v[0], v[1]);
          const end = map(v[2], v[3]);
          ops.push(
            appendBezierCurve(
              cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1]),
              end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1]),
              end[0], end[1],
            ),
          );
          cur = end;
        }
      }
      ops.push(stroke(), popGraphicsState());
      page.pushOperators(...ops);
    }

    for (const t of annots.texts?.[pageNo] || []) {
      const text = (t.text || '').normalize('NFC').replace(/\u00a0/g, ' ').replace(/\r/g, '');
      if (!text.trim()) continue;
      const font = await getFont(t.font, t.weight);
      const fk = font.embedder.font; // fontkit font, for line metrics
      const upm = fk.unitsPerEm;
      const asc = (fk.ascent / upm) * t.size;
      const desc = (fk.descent / upm) * t.size; // negative
      const lineH = t.size * t.lineHeight;
      // Same as CSS: the glyph box sits in the middle of each line box.
      const baseline = (lineH - (asc - desc)) / 2 + asc;
      const color = hexToRgb(rgb, t.color);
      text.split('\n').forEach((line, li) => {
        if (!line) return;
        const [x, y] = map(t.x, t.y + li * lineH + baseline);
        page.pushOperators(pushGraphicsState(), setCharacterSpacing(t.letterSpacing || 0));
        page.drawText(line, { x, y, size: t.size, font, color, rotate: degrees(rot) });
        page.pushOperators(popGraphicsState());
      });
    }
  }

  return doc.save();
}
