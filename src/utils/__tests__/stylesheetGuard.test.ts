// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installStylesheetGuard } from "@/utils/stylesheetGuard";

describe("installStylesheetGuard", () => {
  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    document.head.innerHTML = "";
    window.sessionStorage.clear();
    window.__FAILED_STYLESHEETS__ = undefined;
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  it("retries an early-failed theme stylesheet in place and skips reload when CSS applies", () => {
    const failedLink = document.createElement("link");
    failedLink.rel = "stylesheet";
    failedLink.crossOrigin = "anonymous";
    failedLink.setAttribute("href", "./assets/index-abc123.css");
    document.head.appendChild(failedLink);
    window.__FAILED_STYLESHEETS__ = [failedLink];

    const reload = vi.fn();
    let applied = false;
    cleanup = installStylesheetGuard({
      reload,
      now: () => 100_000,
      hasApplied: () => applied,
    });

    const retryLink = document.querySelector<HTMLLinkElement>('link[data-css-retry="1"]');
    expect(retryLink).not.toBeNull();
    expect(retryLink?.getAttribute("href")).toBe("./assets/index-abc123.css?_css_r=100000");
    expect(retryLink?.crossOrigin).toBe("anonymous");

    applied = true;
    retryLink?.dispatchEvent(new Event("load"));

    expect(reload).not.toHaveBeenCalled();
    expect(document.head.contains(failedLink)).toBe(false);
    expect(document.head.contains(retryLink!)).toBe(true);
  });

  it("reloads once when the retry also fails and enforces the 30s cooldown", () => {
    const failedLink = document.createElement("link");
    failedLink.rel = "stylesheet";
    failedLink.setAttribute("href", "./assets/index-stale.css");
    document.head.appendChild(failedLink);

    const reload = vi.fn();
    let clock = 200_000;
    cleanup = installStylesheetGuard({
      reload,
      now: () => clock,
      hasApplied: () => false,
    });

    failedLink.dispatchEvent(new Event("error"));
    const retryLink = document.querySelector<HTMLLinkElement>('link[data-css-retry="1"]');
    expect(retryLink).not.toBeNull();

    retryLink?.dispatchEvent(new Event("error"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(document.head.contains(retryLink!)).toBe(false);

    // 冷却窗口内（< 30s）再次遇到失败不重复重载，防止断网死循环
    cleanup();
    clock += 10_000;
    const secondLink = document.createElement("link");
    secondLink.rel = "stylesheet";
    secondLink.setAttribute("href", "./assets/index-stale2.css");
    document.head.appendChild(secondLink);

    cleanup = installStylesheetGuard({
      reload,
      now: () => clock,
      hasApplied: () => false,
    });
    secondLink.dispatchEvent(new Event("error"));
    document.querySelector<HTMLLinkElement>('link[data-css-retry="1"]')?.dispatchEvent(new Event("error"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("triggers recovery on load when main stylesheet is present but CSS token is missing", () => {
    const mainLink = document.createElement("link");
    mainLink.rel = "stylesheet";
    mainLink.setAttribute("href", "./assets/index-silent.css");
    document.head.appendChild(mainLink);

    const reload = vi.fn();
    cleanup = installStylesheetGuard({
      reload,
      now: () => 300_000,
      hasApplied: () => false,
    });

    // 若 jsdom 处于 complete 状态则安装时已触发；若非 complete 则派发 load
    if (!document.querySelector('link[data-css-retry="1"]')) {
      window.dispatchEvent(new Event("load"));
    }

    const retryLink = document.querySelector<HTMLLinkElement>('link[data-css-retry="1"]');
    expect(retryLink).not.toBeNull();

    // 即使重试返回 200（如后端回退了 HTML），只要 --surface 仍缺失，依然触发重载
    retryLink?.dispatchEvent(new Event("load"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does nothing when CSS is healthy or no theme stylesheet link exists", () => {
    const reload = vi.fn();
    cleanup = installStylesheetGuard({
      reload,
      now: () => 400_000,
      hasApplied: () => true,
    });

    window.dispatchEvent(new Event("load"));
    expect(document.querySelector('link[data-css-retry="1"]')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});
