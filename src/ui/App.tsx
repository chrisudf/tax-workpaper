import { useEffect, useMemo, useRef, useState } from "react";
import { compute, type Result } from "../engine/index.ts";
import { rememberLang, say, setLang, startLang, tr, type Lang, type Text } from "../i18n.ts";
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
  { title: { zh: "基本情况", en: "Basics" }, view: Basics }, { title: { zh: "上传文件", en: "Upload documents" }, view: Upload },
  { title: { zh: "核对房产和贷款", en: "Properties and loans" }, view: Review }, { title: { zh: "工作支出、ABN 和其他", en: "Work expenses, ABN and other" }, view: Work },
  { title: { zh: "对账", en: "Checks" }, view: Issues }, { title: { zh: "结果和填写表", en: "Result and filling sheet" }, view: Outcome },
];

export function App() {
  const [lang, pick] = useState<Lang>(startLang);
  setLang(lang);
  const [wp, setWp] = useState(newWorkpaper);
  const [step, setStep] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState<Text>();
  const files = useRef(new Map<string, File>()).current;
  const main = useRef<HTMLElement>(null);
  const r = useMemo(() => compute(wp), [wp, lang]);
  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en-AU" : "zh-CN";
    document.title = tr("报税底稿", "Tax workpaper");
  }, [lang]);

  const latest = useRef(wp);
  const replace = (next: Workpaper) => { latest.current = next; setWp(next); };
  const edit: StepProps["edit"] = (change) => {
    const draft = structuredClone(latest.current);
    change(draft);
    // An input the engine cannot handle must never take the page, and the unsaved work, down with it.
    try { compute(draft); } catch (e) {
      const why = e instanceof Error ? e.message : e;
      return setNote({ zh: `刚才的修改算不出来，已经撤销（${why}）。之前填的都还在。`, en: `That change could not be calculated, so it was undone (${why}). Everything you entered before is still here.` });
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
      setNote({ zh: `已恢复这个浏览器里自动保存的进度（${new Date(s.at).toLocaleString("zh-CN")}）。`, en: `Restored the saved progress kept in this browser (${new Date(s.at).toLocaleString("en-AU")}).` });
    }).catch(() => { 
      // Saving now would replace the copy that could not be read, originals included.
      if (live) { setAuto(false); setNote({ zh: "这个浏览器里自动保存的进度读不出来，没有恢复，这次也先不自动保存。原来那份还在浏览器里；重新勾选自动保存，会用页面上的内容把它换掉。", en: "The saved progress kept in this browser could not be read, so nothing was restored and automatic saving is off for this visit. The old copy is still in the browser. Ticking the box again replaces it with what is on the page." }); }
    });
    return () => { live = false; };
    // Once, when the page opens: switching it on later must not replace what is on the page.
  }, []);
  useEffect(() => {
    if (!auto || !dirty) return;
    const timer = setTimeout(() => {
      // Something typed while the copy was being written is not in it: stay dirty, and its own timer saves it.
      keep(wp, files).then(() => { setKept(Date.now()); if (latest.current === wp) setDirty(false); })
        .catch(() => setNote({ zh: "自动保存没成功：浏览器的存储空间不够，或者开着无痕模式。请用“保存进度”存成文件。", en: "Saving automatically did not work: the browser is out of storage space, or it is in private browsing. Use \"Save progress\" to save a file instead." }));
    }, 600);
    return () => clearTimeout(timer);
  }, [wp, auto, dirty, files]);
  const toggleAuto = (on: boolean) => {
    if (on) { turnOn(); setAuto(true); setDirty(true); return; }
    if (!confirm(tr("会删掉这个浏览器里保存的进度和原始文件。页面上现在的内容不受影响。继续吗？", "This deletes the saved progress and original files kept in this browser. What is on the page now is not affected. Continue?"))) return;
    // Off first: a save still waiting for its moment must not put the originals back after they were deleted.
    setAuto(false); setKept(undefined); setDirty(true);
    void turnOff();
  };

  const open = async (file?: File) => {
    if (!file || (dirty && !confirm(tr("打开另一份进度会替换现在填的内容，继续吗？", "Opening another progress file replaces what you have entered. Continue?")))) return;
    try {
      const next = openProject(await file.text());
      compute(next); // a damaged file must fail here, not while drawing the page
      replace(next); setDirty(auto); go(0);
      setNote({ zh: "进度已打开。原始 PDF 不在进度文件里，要导出凭证包就再拖一次同样的文件。", en: "Saved progress opened. The original PDFs are not in the progress file, so drop the same files in again if you want to download the evidence pack." });
    } catch { setNote({ zh: "打不开：这不是报税底稿的进度文件，或者文件已经损坏。", en: "Could not open it: this is not a Tax workpaper progress file, or the file is damaged." }); }
  };

  const openIssues = r.issues.filter((i) => !i.settled);
  const must = openIssues.filter((i) => i.level === "fix").length;
  const ask = openIssues.filter((i) => i.level === "check").length;
  const View = STEPS[step].view;
  const other: Lang = lang === "en" ? "zh" : "en";
  return (
    <div className="app">
      <aside>
        <div className="brand"><strong>{tr("报税底稿", "Tax workpaper")}</strong><span>{tr(`${r.rules.label} 财年`, `${r.rules.label} income year`)}</span></div>
        <button className="lang" lang={other === "en" ? "en" : "zh-CN"} aria-label={other === "en" ? "Switch to English" : "切换到中文"} onClick={() => { rememberLang(other); pick(other); }}>{other === "en" ? "English" : "中文"}</button>
        <nav aria-label={tr("步骤", "Steps")}>
          {STEPS.map((s, i) => (
            <button key={s.title.zh} className={i === step ? "on" : ""} aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              <i>{i + 1}</i>{say(s.title)}
              {i === 4 && must + ask > 0 && <b className={must ? "fix" : "check"} aria-label={tr(`${must} 项必须处理，${ask} 项要确认`, `${must} must fix, ${ask} to confirm`)}>{must + ask}</b>}
            </button>
          ))}
        </nav>
        <dl className="running">
          {r.persons.map((p) => (
            <div key={p.person.id}>
              <dt>{nameOf(p.person)}</dt>
              <dd className={p.outcome < 0 ? "pay" : "refund"}>{p.taxable || p.withheld ? `${p.outcome < 0 ? tr("补", "To pay") : tr("退", "Refund")} ${money(Math.abs(p.outcome))}` : "—"}</dd>
            </div>
          ))}
          {must > 0 && <p>{tr(`还有 ${must} 项必须处理，金额会变`, `${must} ${must === 1 ? "item" : "items"} you must fix, so these amounts will change`)}</p>}
        </dl>
        <div className="project">
          <button onClick={() => { saveProject(wp); setDirty(false); }}>{tr("保存进度", "Save progress")}</button>
          <label className="btn">{tr("打开进度", "Open progress")}<input type="file" accept=".json" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </div>
        {canStore() && <label className="tick auto"><input type="checkbox" checked={auto} onChange={(e) => toggleAuto(e.target.checked)} /><span>{tr("在这个浏览器里自动保存", "Save automatically in this browser")}</span></label>}
        <p className="privacy">{tr("文件只在这台电脑的浏览器里处理，不会上传。", "Your files are handled only in the browser on this computer. Nothing is uploaded. ")}{auto
          ? tr(
            `进度和原始文件存在这个浏览器里，下次打开自动恢复${kept ? `（上次保存 ${new Date(kept).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}）` : ""}。用同一个浏览器的人都能看到，公用电脑不要开；取消勾选就全部删掉。`,
            `Your progress and original files are kept in this browser and come back the next time you open the page${kept ? ` (last saved ${new Date(kept).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" })})` : ""}. Anyone who uses this browser can see them, so leave this off on a shared computer. Untick the box to delete everything.`,
          )
          : tr("关掉页面就没了，记得保存进度。", "Closing the page loses everything, so remember to save your progress.")}</p>
      </aside>
      <main ref={main} tabIndex={-1}>
        {note && <div className="notice" role="status">{say(note)}<button className="link" onClick={() => setNote(undefined)}>{tr("知道了", "OK")}</button></div>}
        <header><h1>{say(STEPS[step].title)}</h1></header>
        <View wp={wp} r={r} edit={edit} files={files} go={go} />
        <footer className="pager">
          {step > 0 && <button onClick={() => go(step - 1)}>{tr("上一步", "Back")}</button>}
          {step < STEPS.length - 1 && <button className="primary" onClick={() => go(step + 1)}>{tr(`下一步：${STEPS[step + 1].title.zh}`, `Next: ${STEPS[step + 1].title.en}`)}</button>}
        </footer>
        <p className="disclaimer">{tr(
          "这是自助整理和计算工具，不是注册税务代理（registered tax agent），不提供税务意见，也不会替你申报。每个人在自己的 myTax 里核对并提交，对申报内容负责的是本人。拿不准的地方请查 ATO 官网或找注册税务代理。",
          "This is a self-help tool for organising your records and working out the numbers. It is not a registered tax agent, does not give tax advice and does not lodge for you. Each person checks and lodges in their own myTax and is responsible for what they lodge. If you are unsure about something, check the ATO website or ask a registered tax agent.",
        )}</p>
      </main>
    </div>
  );
}
