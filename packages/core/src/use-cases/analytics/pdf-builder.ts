import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export interface PdfTableColumn {
  label: string;
  x: number;
  maxChars: number;
}

export interface BuildOperationalPdfInput {
  title: string;
  subtitle: string;
  columns: PdfTableColumn[];
  rows: string[][];
  summaryLines?: string[];
  emptyMessage?: string;
  footerPrefix?: string;
}

function sanitizePdfText(value: string): string {
  // pdf-lib StandardFonts use WinAnsi encoding; replace unsupported characters safely.
  return value.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(1, maxLen - 1))}…`;
}

export async function buildOperationalPdf(input: BuildOperationalPdfInput): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 841.89; // A4 landscape
  const pageHeight = 595.28;
  const margin = 36;
  const rowHeight = 19;

  const createPageWithHeader = () => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    page.drawText(sanitizePdfText(input.title), {
      x: margin,
      y,
      size: 13,
      font: fontBold,
      color: rgb(0.118, 0.227, 0.373),
    });

    y -= 15;
    page.drawText(sanitizePdfText(input.subtitle), {
      x: margin,
      y,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.3, 0.33, 0.38),
    });

    y -= 14;
    page.drawRectangle({
      x: margin,
      y: y - 16,
      width: pageWidth - margin * 2,
      height: 18,
      color: rgb(0.945, 0.953, 0.961),
      borderColor: rgb(0.87, 0.886, 0.902),
      borderWidth: 0.75,
    });

    for (const col of input.columns) {
      page.drawText(sanitizePdfText(col.label), {
        x: col.x + 3,
        y: y - 11,
        size: 7.5,
        font: fontBold,
        color: rgb(0.22, 0.25, 0.3),
      });
    }

    return { page, cursorY: y - 29 };
  };

  let { page, cursorY } = createPageWithHeader();

  if (input.rows.length === 0) {
    page.drawText(
      sanitizePdfText(input.emptyMessage ?? 'Sin registros para el período seleccionado.'),
      {
        x: margin + 4,
        y: cursorY,
        size: 9,
        font: fontRegular,
        color: rgb(0.4, 0.44, 0.5),
      },
    );
    cursorY -= rowHeight;
  } else {
    for (const row of input.rows) {
      if (cursorY < margin + 32) {
        ({ page, cursorY } = createPageWithHeader());
      }

      page.drawLine({
        start: { x: margin, y: cursorY - 5 },
        end: { x: pageWidth - margin, y: cursorY - 5 },
        thickness: 0.5,
        color: rgb(0.91, 0.925, 0.937),
      });

      input.columns.forEach((col, index) => {
        const raw = row[index] ?? '';
        page.drawText(sanitizePdfText(truncateText(raw, col.maxChars)), {
          x: col.x + 3,
          y: cursorY,
          size: 8,
          font: fontRegular,
          color: rgb(0.07, 0.09, 0.15),
        });
      });

      cursorY -= rowHeight;
    }
  }

  if (input.summaryLines && input.summaryLines.length > 0) {
    const boxHeight = input.summaryLines.length * 14 + 12;
    if (cursorY - boxHeight < margin + 20) {
      ({ page, cursorY } = createPageWithHeader());
    }
    const topY = cursorY - 4;
    page.drawRectangle({
      x: margin,
      y: topY - boxHeight,
      width: pageWidth - margin * 2,
      height: boxHeight,
      color: rgb(0.973, 0.976, 0.98),
      borderColor: rgb(0.87, 0.886, 0.902),
      borderWidth: 0.75,
    });
    input.summaryLines.forEach((line, idx) => {
      page.drawText(sanitizePdfText(line), {
        x: margin + 8,
        y: topY - 14 - idx * 14,
        size: 8.5,
        font: idx === 0 ? fontBold : fontRegular,
        color: rgb(0.07, 0.09, 0.15),
      });
    });
  }

  const footerPrefix = input.footerPrefix ?? 'GHR Operacion Hotelera';
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(sanitizePdfText(`${footerPrefix} - Pagina ${idx + 1} de ${pages.length}`), {
      x: margin,
      y: 16,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.42, 0.45, 0.5),
    });
  });

  return pdfDoc.save();
}
