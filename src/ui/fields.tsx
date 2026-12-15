import { useEffect, useId, useState, type ReactNode } from "react";
import type { Cents, Status } from "../model.ts";
import { statusText } from "../engine/index.ts";
import { say, tr, type Text } from "../i18n.ts";
import { cents } from "../util.ts";

export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode; wide?: boolean }) {
  const id = useId();
  return (
    <div className={wide ? "field wide" : "field"}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

/** Number fields commit on blur, so a half-typed number never reaches the calculation. */
export function Money({ id, value, onChange, label, negative }: { id?: string; value: Cents | undefined; onChange: (v: Cents) => void; label?: string; negative?: boolean }) {
  const shown = value ? (value / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState<Text>();
  useEffect(() => { setText(shown); setBad(undefined); }, [shown]);
  const commit = () => {
    if (!text.trim()) return setBad(undefined), onChange(0);
    try {
      const v = cents(text);
      if (v < 0 && !negative) return setBad({ zh: "不能是负数", en: "Cannot be negative" });
      setBad(undefined);
      setText((v / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      onChange(v);
    } catch {
      setBad({ zh: "请只填数字，例如 1234.50", en: "Enter numbers only, for example 1234.50" });
    }
  };
  return (
    <span className="money">
      <span aria-hidden="true">$</span>
      <input id={id} aria-label={label} inputMode="decimal" value={text} placeholder="0.00" aria-invalid={!!bad} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      {bad && <em role="alert">{say(bad)}</em>}
    </span>
  );
}
export function Num({ id, value, onChange, label, max, suffix, placeholder }: { id?: string; value: number | undefined; onChange: (v: number | undefined) => void; label?: string; max: number; suffix?: string; placeholder?: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(value === undefined ? "" : String(value)); setBad(false); }, [value]);
  const commit = () => {
    const v = text.trim() === "" ? undefined : Number(text);
    if (v !== undefined && !(v >= 0 && v <= max)) return setBad(true);
    setBad(false);
    onChange(v);
  };
  return (
    <span className="num">
      <input id={id} aria-label={label} inputMode="decimal" value={text} placeholder={placeholder} aria-invalid={bad} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      {suffix && <span>{suffix}</span>}
      {bad && <em role="alert">{tr(`请填 0 到 ${max}`, `Enter a number from 0 to ${max}`)}</em>}
    </span>
  );
}
export function Select<T extends string>({ id, value, onChange, options, label }: { id?: string; value: T; onChange: (v: T) => void; options: [T, string][]; label?: string }) {
  return (
    <select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  );
}
export const DateInput = ({ id, value, onChange, label }: { id?: string; value?: string; onChange: (v: string | undefined) => void; label?: string }) => (
  <input id={id} aria-label={label} type="date" min="1980-01-01" max="2035-12-31" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />
);
export const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className="tick"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>
);
export const Tag = ({ status }: { status: Status }) => <span className={`tag ${status}`}>{statusText(status)}</span>;
export const Ext = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;
