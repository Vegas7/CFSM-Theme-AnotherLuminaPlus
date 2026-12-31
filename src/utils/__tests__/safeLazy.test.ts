// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isChunkLoadError, tryGuardedChunkReload } from "@/utils/safeLazy";

describe("isChunkLoadError", () => {
  it("identifies standard dynamic import failures", () => {
    expect(
      isChunkLoadError(new Error("Failed to fetch dynamically imported module: https://nodes.aii.one/assets/ThemeManage-BXqMeVuN.js")),
    ).toBe(true);

    expect(
      isChunkLoadError(new Error("Failed to load module script")),
    ).toBe(true);

    expect(
      isChunkLoadError(new Error("error loading dynamically imported module")),
    ).toBe(true);

    expect(
      isChunkLoadError("Failed to fetch dynamically imported module"),
    ).toBe(true);
  });

  it("returns false for regular application errors", () => {
    expect(isChunkLoadError(new Error("Network request failed"))).toBe(false);
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe("tryGuardedChunkReload", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("reloads once and enforces a 15s cooldown window", () => {
    const reload = vi.fn();
    let clock = 50_000;

    expect(tryGuardedChunkReload({ now: () => clock, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    clock += 5_000;
    expect(tryGuardedChunkReload({ now: () => clock, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    clock += 15_000;
    expect(tryGuardedChunkReload({ now: () => clock, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("fails safe without throwing or reloading when sessionStorage is unavailable", () => {
    const reload = vi.fn();
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, "sessionStorage");
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new DOMException("Denied", "SecurityError");
      },
    });
    try {
      expect(tryGuardedChunkReload({ now: () => 100_000, reload })).toBe(false);
      expect(reload).not.toHaveBeenCalled();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, "sessionStorage", originalDescriptor);
      }
    }
  });
});
