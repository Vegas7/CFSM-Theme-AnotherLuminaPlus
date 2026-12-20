// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { applyResolvedAppearance } from "@/hooks/usePreferences";

describe("applyResolvedAppearance Apple canvas colors & frosted nav preservation", () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000" /><meta name="apple-mobile-web-app-status-bar-style" content="default" />';
    document.body.innerHTML = '<header class="mao-top-nav-bar"></header>';
    document.documentElement.removeAttribute("style");
    document.body.removeAttribute("style");
  });

  it("sets pure black (#000000) in dark mode and pure white (#ffffff) in light mode without overwriting frosted nav background", () => {
    const navBar = document.querySelector<HTMLElement>(".mao-top-nav-bar")!;

    applyResolvedAppearance("dark");
    expect(document.documentElement.dataset.appearance).toBe("dark");
    expect(document.documentElement.style.backgroundColor).toBe("rgb(0, 0, 0)");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#000000");
    expect(navBar.style.backgroundColor).toBe("");

    applyResolvedAppearance("light");
    expect(document.documentElement.dataset.appearance).toBe("light");
    expect(document.documentElement.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#ffffff");
    expect(navBar.style.backgroundColor).toBe("");
  });
});
