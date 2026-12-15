import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { pageLines } from "./pages.ts";

// The worker is served with the app itself: no CDN, so nothing about the user's files leaves the machine.
GlobalWorkerOptions.workerSrc = workerUrl;

export async function readPdf(data: Uint8Array): Promise<string[][]> {
  const task = getDocument({ data, verbosity: 0 });
  try {
    return await pageLines(await task.promise);
  } finally {
    await task.destroy();
  }
}
