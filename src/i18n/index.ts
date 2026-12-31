import { useSyncExternalStore } from "react";

/**
 * 界面语言（中文 / English）。
 *
 * 文案直接以中文原文作为键：`t("保密")` 在中文下原样返回，在英文下查按需加载的 `EN` 词典，
 * 查不到就退回中文（开发环境会在控制台提示缺了哪条）。带变量的文案用 `{name}` 占位：
 * `t("{n} 台在线", { n: 3 })`。
 *
 * 中文用户首屏零词典体积开销；英文用户在 bootstrap 阶段加载完 `en.ts` 再挂载首帧（零闪烁）。
 */

export type Lang = "zh" | "en";

const STORAGE_KEY = "cfsm-anotherluminaplus:lang";

function detectLang(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    // 隐私模式等读不到本地存储时按浏览器语言来。
  }
  // 测试用例都按中文文案写断言。
  if (import.meta.env.MODE === "test") return "zh";
  const preferred =
    typeof navigator !== "undefined"
      ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
      : [];
  if (preferred.length === 0) return "zh";
  return preferred.some((value) => /^zh\b/i.test(value)) ? "zh" : "en";
}

let current: Lang = detectLang();
let englishDict: Record<string, string> | null = null;
let englishDictPromise: Promise<Record<string, string> | null> | null = null;
let dictVersion = 0;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

function getLangSnapshot(): string {
  return `${current}:${dictVersion}`;
}

function syncDocumentLang(lang: Lang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
}

syncDocumentLang(current);

/** 按需加载英文词典；中文下直接返回，不产生任何网络请求。失败时降级放行，绝不阻塞首屏挂载。 */
export async function ensureLangLoaded(lang: Lang = current): Promise<void> {
  if (lang !== "en" || englishDict) return;
  englishDictPromise ??= import("./en")
    .then((mod) => {
      englishDict = mod.EN;
      dictVersion += 1;
      if (current === "en") notifyListeners();
      return mod.EN;
    })
    .catch((err) => {
      englishDictPromise = null;
      console.warn("[i18n] 英文词典加载失败，已降级为默认文案：", err);
      return null;
    });
  await englishDictPromise;
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  if (lang === current) return;
  current = lang;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // 写不进去也不影响本次会话切换。
  }
  syncDocumentLang(lang);
  if (lang === "en" && !englishDict) {
    void ensureLangLoaded("en");
  }
  notifyListeners();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLang(): Lang {
  // 订阅包含 dictVersion 的快照：从中文在线切英文时，词典异步加载完成后会触发一次有效重绘，
  // 避免 Object.is("en", "en") 跳过更新而让界面停留在中文。
  useSyncExternalStore(subscribe, getLangSnapshot, getLangSnapshot);
  return current;
}

const reportedMissing = new Set<string>();

type Vars = Record<string, string | number>;

function fill(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}

/**
 * 按当前语言取文案；`zh` 是中文原文，同时也是英文词典的键。
 * 同一句中文在不同地方英文不同时（如开关状态的「关闭」= Off、按钮的「关闭」= Close），
 * 传 `context`，词典里用 `"context|中文"` 作键单独写一条。
 */
export function t(zh: string, vars?: Vars, context?: string): string {
  // 不含中文（含全角标点）的文案本来就是通用的（"CPU"、已经翻好的英文等），原样返回。
  if (current === "zh" || !/[　-〿一-鿿＀-￯]/.test(zh)) {
    return fill(zh, vars);
  }
  const dict = englishDict;
  if (!dict) {
    void ensureLangLoaded("en");
    return fill(zh, vars);
  }
  const en = (context ? dict[`${context}|${zh}`] : undefined) ?? dict[zh];
  if (en === undefined) {
    if (import.meta.env.DEV && !reportedMissing.has(zh)) {
      reportedMissing.add(zh);
      console.warn("[i18n] 缺少英文翻译：", zh);
    }
    return fill(zh, vars);
  }
  return fill(en, vars);
}

/** 当前语言下的数字/日期 locale。 */
export function locale(): string {
  return current === "zh" ? "zh-CN" : "en-US";
}
