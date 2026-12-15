// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Workpaper } from "../src/model.ts";

/** The browser's storage is replaced by a record of what was asked of it: happy-dom has no IndexedDB. */
const store = vi.hoisted(() => ({ log: [] as string[], finish: [] as (() => void)[] }));
vi.mock("../src/ui/store.ts", () => ({
  canStore: () => true, storeOn: () => false, turnOn: () => {}, restore: async () => null,
  turnOff: () => { store.log.push("deleted"); return new Promise<void>((ok) => { setTimeout(ok, 2_000); }); },
  keep: (wp: Workpaper) => { store.log.push(`kept ${wp.persons[0].name}`); return new Promise<void>((ok) => { store.finish.push(ok); }); },
}));
const { App } = await import("../src/ui/App.tsx");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const name = (value: string) => act(async () => {
  const input = host.querySelector<HTMLInputElement>("section.card:nth-of-type(2) input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const tick = () => act(async () => { host.querySelector<HTMLInputElement>(".auto input")!.click(); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const written = () => act(async () => { store.finish.splice(0).forEach((ok) => ok()); });

beforeEach(async () => {
  vi.useFakeTimers();
  store.log.length = store.finish.length = 0;
  window.confirm = () => true;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.useRealTimers();
});

it("saves what was typed while the previous copy was still being written", async () => {
  await tick();
  await name("First");
  await wait(700);
  await name("Second");
  await written();
  await wait(700);
  expect(store.log).toEqual(["kept First", "kept Second"]);
});

it("writes nothing more once saving is switched off, even right after a change", async () => {
  await tick();
  await name("First");
  await tick();
  await wait(1_000);
  expect(store.log).toEqual(["deleted"]);
});
