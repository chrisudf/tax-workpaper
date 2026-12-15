import { useEffect, useMemo, useRef, useState } from "react";
import { compute, type Result } from "../engine/index.ts";
import { nameOf, newWorkpaper, type Workpaper } from "../model.ts";
import { money } from "../util.ts";
import { openProject, saveProject } from "./files.ts";
import { canStore, keep, restore, storeOn, turnOff, turnOn } from "./store.ts";
import { Basics } from "./Basics.tsx";
import { Issues } from "./Issues.tsx";
import { Outcome } from "./Outcome.tsx";
import { Review } from "./Review.tsx";
import { Upload } from "./Upload.tsx";
import { Work } from "./Work.tsx";

export interface StepProps {
  wp: Workpaper; r: Result;
  /** Change a copy of the workpaper; the whole result is recomputed from it. */
  edit: (change: (draft: Workpaper) => void) => void;
  /** Original files by hash. They stay in memory and are never part of the saved project. */
  files: Map<string, File>;
  go: (step: number) => void;
}
const STEPS = [
  { title: "基本情况", view: Basics }, { title: "上传文件", view: Upload }, { title: "核对房产和贷款", view: Review },
  { title: "工作支出、ABN 和其他", view: Work }, { title: "对账", view: Issues }, { title: "结果和填写表", view: Outcome },
];

export function App() {
  const [wp, setWp] = useState(newWorkpaper);
  const [step, setStep] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState("");
  const files = useRef(new Map<string, File>()).current;
  const main = useRef<HTMLElement>(null);
  const r = useMemo(() => compute(wp), [wp]);

  const latest = useRef(wp);
  const replace = (next: Workpaper) => { latest.current = next; setWp(next); };
  const edit: StepProps["edit"] = (change) => {
    const draft = structuredClone(latest.current);
    change(draft);
    // An input the engine cannot handle must never take the page, and the unsaved work, down with it.
    try { compute(draft); } catch (e) {
      return setNote(`刚才的修改算不出来，已经撤销（${e instanceof Error ? e.message : e}）。之前填的都还在。`);
    }
    replace(draft);
    setDirty(true);
  };
  const go = (n: number) => { setStep(n); main.current?.focus(); scrollTo(0, 0); };
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Opt-in copy in this browser. It is read back once, and written a moment after each change.
  const [auto, setAuto] = useState(storeOn);
  const [kept, setKept] = useState<number>();
  useEffect(() => {
    if (!auto) return;
    let live = true;
    restore().then((s) => {
      if (!live || !s) return;
      const next = openProject(JSON.stringify(s.wp));
      compute(next);
      for (const [hash, file] of s.files) files.set(hash, file);
      replace(next); setKept(s.at);
      setNote(`已恢复这个浏览器里自动保存的进度（${new Date(s.at).toLocaleString("zh-CN")}）。`);
    }).catch(() => { if (live) setNote("这个浏览器里自动保存的进度读不出来，没有恢复。"); });
    return () => { live = false; };
    // Once, when the page opens: switching it on later must not replace what is on the page.
  }, []);
  useEffect(() => {
    if (!auto || !dirty) return;
    const timer = setTimeout(() => {
      keep(wp, files).then(() => { setKept(Date.now()); setDirty(false); })
        .catch(() => setNote("自动保存没成功：浏览器的存储空间不够，或者开着无痕模式。请用“保存进度”存成文件。"));
    }, 600);
    return () => clearTimeout(timer);
  }, [wp, auto, dirty, files]);
  const toggleAuto = (on: boolean) => {
    if (on) { turnOn(); setAuto(true); setDirty(true); return; }
    if (!confirm("会删掉这个浏览器里保存的进度和原始文件。页面上现在的内容不受影响。继续吗？")) return;
    void turnOff().then(() => { setAuto(false); setKept(undefined); setDirty(true); });
  };

  const open = async (file?: File) => {
    if (!file || (dirty && !confirm("打开另一份进度会替换现在填的内容，继续吗？"))) return;
    try {
      const next = openProject(await file.text());
      compute(next); // a damaged file must fail here, not while drawing the page
      replace(next); setDirty(auto); go(0);
      setNote("进度已打开。原始 PDF 不在进度文件里，要导出凭证包就再拖一次同样的文件。");
    } catch { setNote("打不开：这不是报税底稿的进度文件，或者文件已经损坏。"); }
  };

  const openIssues = r.issues.filter((i) => !i.settled);
  const must = openIssues.filter((i) => i.level === "fix").length;
  const ask = openIssues.filter((i) => i.level === "check").length;
  const View = STEPS[step].view;
  return (
    <div className="app">
      <aside>
        <div className="brand"><strong>报税底稿</strong><span>{r.rules.label} 财年</span></div>
        <nav aria-label="步骤">
          {STEPS.map((s, i) => (
            <button key={s.title} className={i === step ? "on" : ""} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              <i>{i + 1}</i>{s.title}
              {i === 4 && must + ask > 0 && <b className={must ? "fix" : "check"} aria-label={`${must} 项必须处理，${ask} 项要确认`}>{must + ask}</b>}
            </button>
          ))}
        </nav>
        <dl className="running">
          {r.persons.map((p) => (
            <div key={p.person.id}>
              <dt>{nameOf(p.person)}</dt>
              <dd className={p.outcome < 0 ? "pay" : "refund"}>{p.taxable || p.withheld ? `${p.outcome < 0 ? "补" : "退"} ${money(Math.abs(p.outcome))}` : "—"}</dd>
            </div>
          ))}
          {must > 0 && <p>还有 {must} 项必须处理，金额会变</p>}
        </dl>
        <div className="project">
          <button onClick={() => { saveProject(wp); setDirty(false); }}>保存进度</button>
          <label className="btn">打开进度<input type="file" accept=".json" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </div>
        {canStore() && <label className="tick auto"><input type="checkbox" checked={auto} onChange={(e) => toggleAuto(e.target.checked)} /><span>在这个浏览器里自动保存</span></label>}
        <p className="privacy">文件只在这台电脑的浏览器里处理，不会上传。{auto
          ? `进度和原始文件存在这个浏览器里，下次打开自动恢复${kept ? `（上次保存 ${new Date(kept).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}）` : ""}。用同一个浏览器的人都能看到，公用电脑不要开；取消勾选就全部删掉。`
          : "关掉页面就没了，记得保存进度。"}</p>
      </aside>
      <main ref={main} tabIndex={-1}>
        {note && <div className="notice" role="status">{note}<button className="link" onClick={() => setNote("")}>知道了</button></div>}
        <header><h1>{STEPS[step].title}</h1></header>
        <View wp={wp} r={r} edit={edit} files={files} go={go} />
        <footer className="pager">
          {step > 0 && <button onClick={() => go(step - 1)}>上一步</button>}
          {step < STEPS.length - 1 && <button className="primary" onClick={() => go(step + 1)}>下一步：{STEPS[step + 1].title}</button>}
        </footer>
        <p className="disclaimer">这是自助整理和计算工具，不是注册税务代理（registered tax agent），不提供税务意见，也不会替你申报。每个人在自己的 myTax 里核对并提交，对申报内容负责的是本人。拿不准的地方请查 ATO 官网或找注册税务代理。</p>
      </main>
    </div>
  );
}
