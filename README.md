# PDF Studio (adobeweb)

A web PDF reader with an editor-style interface. This first version opens a PDF from your computer (file picker or drag and drop) and shows every page. Rectangles and text can be added, are kept in the browser, and can be downloaded as a PDF. The other tools are still placeholders.

Live site: https://minhdua-coder.github.io/adobeweb/

## Stack

- [Vite](https://vite.dev/) with plain JavaScript (no framework)
- [pdf.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`) to render pages
- [pdf-lib](https://pdf-lib.js.org/) with `@pdf-lib/fontkit` to write edits into the downloaded PDF

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # output in dist/, served under /adobeweb/
```

## What works now

- Open a PDF with **Select a file**, the upload icon, Ctrl+O, or drag and drop
- All pages rendered (lazily, as you scroll)
- Zoom: fit width, presets, +/- buttons, Ctrl + mouse wheel, Ctrl +/-
- Page number, previous/next page, page size in inches
- Tabs All tools / Edit / Convert / E-Sign switch the left panel
- **Rectangle** tool on the rail: drag to draw, click a shape for fill, line color and width
- **Add text box** tool on the rail (or Edit > Text): click a page and type. The format bar above the box sets
  font (Roboto, Noto Serif, Roboto Mono, and handwriting fonts Charm and Mali), weight (Light, Regular, Medium, Bold), size with A− / A+,
  color, letter spacing (pt) and line spacing (× size). Drag the blue dot to move a box; empty boxes are removed.
- **Saved in the browser**: the open PDF (IndexedDB) and all rectangles and text (localStorage) come back after
  a reload or a later visit. Closing the file (X or Home) forgets it.
- **Download** (toolbar download icon or Ctrl+S): writes the rectangles and text into a new PDF with pdf-lib.
  The same font files are used on screen and in the PDF, so Vietnamese text keeps its accents.
- Open the site with `?sample` to load a generated two-page test PDF (page 2 is rotated).

## Placeholders (names only)

Modify page (rotate, insert, delete, extract, organize), add content (image, header and footer, watermark, link), the tool rail (comment, highlight, draw, sign), print, search, sign in.

## Deploy

`.github/workflows/deploy.yml` builds and deploys to GitHub Pages on every push to `main`.
