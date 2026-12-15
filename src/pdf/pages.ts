import type { PDFDocumentProxy } from "pdfjs-dist";
import { piecesToLines } from "./lines.ts";

/** Shared by the browser and by the Node scripts, so both see exactly the same lines. */
export async function pageLines(doc: PDFDocumentProxy): Promise<string[][]> {
  const pages: string[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    pages.push(piecesToLines(items.flatMap((it) => ("str" in it ? [{ str: it.str, x: it.transform[4], y: it.transform[5], width: it.width, height: it.height }] : []))));
  }
  return pages;
}
