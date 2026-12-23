# PDF Studio (adobeweb)

A web PDF reader with an editor-style interface. This first version opens a PDF from your computer (file picker or drag and drop) and shows every page. The editing tools are placeholders: they show their names but do nothing yet.

Live site: https://minhdua-coder.github.io/adobeweb/

## Stack

- [Vite](https://vite.dev/) with plain JavaScript (no framework)
- [pdf.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`) to render pages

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

## Placeholders (names only)

Modify page (rotate, insert, delete, extract, organize), add content (text, image, header and footer, watermark, link), the tool rail (select, comment, highlight, draw, text box, sign), save, print, search, sign in.

## Deploy

`.github/workflows/deploy.yml` builds and deploys to GitHub Pages on every push to `main`.
