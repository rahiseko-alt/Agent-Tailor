// Minimal typings for the parts of pdfjs-dist this product uses, so the
// build does not depend on how the library lays out its own type files.
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export interface PdfTextItem {
    str: string;
    transform: number[];
  }
  export interface PdfTextContent {
    items: Array<PdfTextItem | { type: string }>;
  }
  export interface PdfPageProxy {
    getTextContent(): Promise<PdfTextContent>;
  }
  export interface PdfDocumentProxy {
    numPages: number;
    getPage(pageNumber: number): Promise<PdfPageProxy>;
  }
  export interface GetDocumentParams {
    data: Uint8Array;
    useSystemFonts?: boolean;
    isEvalSupported?: boolean;
  }
  export function getDocument(params: GetDocumentParams): { promise: Promise<PdfDocumentProxy> };
}
