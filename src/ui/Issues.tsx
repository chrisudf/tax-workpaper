import { useState } from "react";
import type { Result } from "../engine/index.ts";
import { tr } from "../i18n.ts";
import type { StepProps } from "./App.tsx";

type Found = Result["issues"][number];
const levelName = (l: Found["level"]) => ({ fix: tr("必须处理", "Must fix"), check: tr("要确认", "To confirm"), info: tr("提示", "Note") })[l];
/** Which step holds the fields that settle this. */
function stepOf(i: Found): number {
  if (i.key === "unread") return 3;
  if (i.key.startsWith("doc:")) return i.level === "fix" ? 2 : 1;
  if (i.propertyId || i.key.startsWith("loan:")) return /:(gap|norent|agent)/.test(i.key) ? 1 : 2;
  if (/:(help|health)$/.test(i.key)) return 0;
  return /:(nosalary|salaryboth|ready)/.test(i.key) ? 2 : 3;
}

export function Issues({ r, edit, go }: StepProps) {
  const open = r.issues.filter((i) => !i.settled);
  const done = r.issues.filter((i) => i.settled);
  return (
    <>
      <p className="lead">{tr("会计师该做的核对都在这里：缺哪份单据、哪里重复、哪个数字对不上。处理不了的写一句原因再标为已处理，这句话会进凭证包。", "These are the checks an accountant would make: which document is missing, what is counted twice, which figure does not match. If you cannot fix one, write a short reason and mark it as settled. The reason goes into the evidence pack.")}</p>
      {open.length === 0 && <div className="callout ok">{tr("没有待处理的项目。", "Nothing is waiting to be dealt with.")}</div>}
      {(["fix", "check", "info"] as const).map((level) => {
        const list = open.filter((i) => i.level === level);
        return list.length > 0 && (
          <section className="card" key={level}>
            <h2>{levelName(level)}{tr(`（${list.length}）`, ` (${list.length})`)}</h2>
            <ul className={`issues ${level}`}>{list.map((i) => <Row key={i.key} i={i} go={() => go(stepOf(i))} settle={(note) => edit((d) => { d.settled[i.key] = { note, about: i.about }; })} />)}</ul>
          </section>
        );
      })}
      {done.length > 0 && (
        <section className="card">
          <h2>{tr(`已处理（${done.length}）`, `Settled (${done.length})`)}</h2>
          <ul className="issues done">{done.map((i) => (
            <li key={i.key}><div><b>{i.title}</b><p>{tr("处理说明：", "Note: ")}{i.settled}</p></div><button className="link" onClick={() => edit((d) => { delete d.settled[i.key]; })}>{tr("重新打开", "Reopen")}</button></li>
          ))}</ul>
        </section>
      )}
    </>
  );
}

function Row({ i, go, settle }: { i: Found; go: () => void; settle: (note: string) => void }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <li>
      <div><b>{i.title}</b><p>{i.detail}</p>{i.before && <p className="before">{tr(`之前标过已处理（${i.before}），但情况或提示内容变了，请重新看一下。`, `You settled this before (${i.before}), but the facts or the wording have changed since. Check it again.`)}</p>}
        {note !== null && (
          <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) settle(note.trim()); }}>
            <input autoFocus aria-label={tr("处理说明", "Note")} placeholder={tr("为什么可以放过，例如：和中介确认过", "Why this is fine, e.g. confirmed with the agent")} value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="primary" disabled={!note.trim()}>{tr("标为已处理", "Mark as settled")}</button>
            <button type="button" className="link" onClick={() => setNote(null)}>{tr("取消", "Cancel")}</button>
          </form>
        )}
      </div>
      {note === null && <div className="acts">{i.level !== "info" && <button onClick={go}>{tr("去处理", "Fix it")}</button>}<button className="link" onClick={() => setNote(i.before ?? "")}>{tr("写说明放过", "Settle with a note")}</button></div>}
    </li>
  );
}
