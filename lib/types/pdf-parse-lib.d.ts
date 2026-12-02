declare module "pdf-parse/lib/pdf-parse.js" {
  interface PdfParseResult {
    text: string;
    numpages: number;
    info?: { Title?: string; Author?: string; [key: string]: unknown };
  }
  const pdfParse: (data: Buffer, options?: Record<string, unknown>) => Promise<PdfParseResult>;
  export default pdfParse;
}
