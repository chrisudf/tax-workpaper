import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pageLines } from "../src/pdf/pages.ts";

export async function readPdfNode(data: Uint8Array): Promise<string[][]> {
  const task = getDocument({ data, verbosity: 0 });
  try {
    return await pageLines(await task.promise);
  } finally {
    await task.destroy();
  }
}
