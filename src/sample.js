// A small generated PDF for trying the editor: open the site with ?sample
export async function makeSamplePdf() {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Sample page ${i}`, { x: 72, y: 700, size: 28, font: bold, color: rgb(0.1, 0.1, 0.1) });
    for (let l = 0; l < 14; l++) {
      page.drawText('The quick brown fox jumps over the lazy dog. 0123456789', {
        x: 72, y: 650 - l * 22, size: 12, font, color: rgb(0.35, 0.35, 0.35),
      });
    }
    page.drawRectangle({ x: 72, y: 120, width: 468, height: 120, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 1 });
    if (i === 2) page.setRotation(degrees(90));
  }
  return doc.save();
}
