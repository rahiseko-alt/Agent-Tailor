import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface PositionedText {
  str: string;
  x: number;
  y: number;
}

export interface PdfPageText {
  pageNumber: number;
  items: PositionedText[];
}

export interface ExtractedPdf {
  pageCount: number;
  pages: PdfPageText[];
  totalChars: number;
}

// Pulls the text layer out of a PDF, keeping the position of every text run
// so the statement parser can tell which column a value belongs to.
// Scanned-image PDFs have no text layer: they come back with (almost) no
// characters and the caller reports that no text could be extracted.
export async function extractPdfText(data: Uint8Array): Promise<ExtractedPdf> {
  const doc = await getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  const pages: PdfPageText[] = [];
  let totalChars = 0;
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const items: PositionedText[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const text = item.str.trim();
      if (!text) continue;
      totalChars += text.length;
      items.push({ str: text, x: item.transform[4], y: item.transform[5] });
    }
    pages.push({ pageNumber, items });
  }
  return { pageCount: doc.numPages, pages, totalChars };
}
