import { useState } from "react";
import { aboutOf, type Result } from "../engine/index.ts";
import type { StepProps } from "./App.tsx";

type Found = Result["issues"][number];
const LEVEL = { fix: "必须处理", check: "要确认", info: "提示" } as const;
/** Which step holds the fields that settle this. */
function stepOf(i: Found): number {
  if (i.key === "unread") return 3;
  if (i.key.startsWith("doc:")) return i.level === "fix" ? 2 : 1;
  if (i.propertyId || i.key.startsWith("loan:")) return /:(gap|norent|agent)/.test(i.key) ? 1 : 2;
  if (/:(abn|help|health)$/.test(i.key)) return 0;
  return /:(nosalary|salaryboth|ready)/.test(i.key) ? 2 : 3;
}

export function Issues({ r, edit, go }: StepProps) {
  const open = r.issues.filter((i) => !i.settled);
  const done = r.issues.filter((i) => i.settled);
  return (
    <>
      <p className="lead">会计师该做的核对都在这里：缺哪份单据、哪里重复、哪个数字对不上。处理不了的写一句原因再标为已处理，这句话会进凭证包。</p>
      {open.length === 0 && <div className="callout ok">没有待处理的项目。</div>}
      {(["fix", "check", "info"] as const).map((level) => {
        const list = open.filter((i) => i.level === level);
        return list.length > 0 && (
          <section className="card" key={level}>
            <h2>{LEVEL[level]}（{list.length}）</h2>
            <ul className={`issues ${level}`}>{list.map((i) => <Row key={i.key} i={i} go={() => go(stepOf(i))} settle={(note) => edit((d) => { d.settled[i.key] = { note, about: aboutOf(i) }; })} />)}</ul>
          </section>
        );
      })}
      {done.length > 0 && (
        <section className="card">
          <h2>已处理（{done.length}）</h2>
          <ul className="issues done">{done.map((i) => (
            <li key={i.key}><div><b>{i.title}</b><p>处理说明：{i.settled}</p></div><button className="link" onClick={() => edit((d) => { delete d.settled[i.key]; })}>重新打开</button></li>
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
      <div><b>{i.title}</b><p>{i.detail}</p>{i.before && <p className="before">之前标过已处理（{i.before}），但情况或提示内容变了，请重新看一下。</p>}
        {note !== null && (
          <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) settle(note.trim()); }}>
            <input autoFocus aria-label="处理说明" placeholder="为什么可以放过，例如：和中介确认过" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="primary" disabled={!note.trim()}>标为已处理</button>
            <button type="button" className="link" onClick={() => setNote(null)}>取消</button>
          </form>
        )}
      </div>
      {note === null && <div className="acts">{i.level !== "info" && <button onClick={go}>去处理</button>}<button className="link" onClick={() => setNote(i.before ?? "")}>写说明放过</button></div>}
    </li>
  );
}
