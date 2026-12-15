/** Rebuild reading-order lines from pdf.js text items. Pure, so tests can feed it plain objects. */
export interface TextPiece {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function piecesToLines(pieces: TextPiece[]): string[] {
  const items = pieces.filter((p) => p.str.trim() !== "");
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; h: number; items: TextPiece[] }[] = [];
  for (const it of items) {
    const row = rows.at(-1);
    const tolerance = Math.max(2, Math.min(it.height || 8, row?.h || 8) * 0.45);
    if (row && Math.abs(row.y - it.y) <= tolerance) row.items.push(it);
    else rows.push({ y: it.y, h: it.height || 8, items: [it] });
  }
  return rows
    .map((row) => {
      row.items.sort((a, b) => a.x - b.x);
      let out = "";
      let end = -Infinity;
      for (const it of row.items) {
        const gap = it.x - end;
        if (out && gap > Math.max(1, (it.height || 8) * 0.15)) out += " ";
        out += it.str;
        end = it.x + it.width;
      }
      return out.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}
