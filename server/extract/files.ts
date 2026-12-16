import 'server-only';
import path from 'node:path';

const MAX_TEXT = 1_000_000;

/** What kind of document a file is, by extension and the first bytes */
export function documentType(fileName: string, buf: Buffer): 'pdf' | 'docx' | 'text' | null {
  const ext = path.extname(fileName).toLowerCase();
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  // DOCX is a zip (PK..) with a .docx name
  if (ext === '.docx' && buf.subarray(0, 2).toString('latin1') === 'PK') return 'docx';
  if (['.txt', '.md', '.markdown', '.csv', '.json', '.log'].includes(ext) && !buf.subarray(0, 8000).includes(0)) return 'text';
  return null;
}

export const DOCUMENT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  text: 'text/plain; charset=utf-8',
};

/** Text of a document for search; null for files we can't read */
export async function extractText(fileName: string, buf: Buffer): Promise<string | null> {
  const type = documentType(fileName, buf);
  let text: string | null = null;
  if (type === 'pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      text = (await parser.getText({ pageJoiner: '' })).text; // no "-- 1 of 3 --" lines between pages
    } finally {
      await parser.destroy();
    }
  } else if (type === 'docx') {
    const mammoth = (await import('mammoth')).default;
    text = (await mammoth.extractRawText({ buffer: buf })).value;
  } else if (type === 'text') {
    text = new TextDecoder('utf-8').decode(buf);
  }
  if (text === null) return null;
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT);
}
