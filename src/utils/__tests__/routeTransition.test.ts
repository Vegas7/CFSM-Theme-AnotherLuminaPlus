import { beforeEach, describe, expect, it } from "vitest";
import {
  clearHomeReturnTransition,
  clearSavedHomeScrollY,
  consumeHomeScrollY,
  hasPendingHomeReturnTransition,
  markHomeReturnTransition,
  saveHomeScrollY,
} from "@/utils/routeTransition";

describe("routeTransition", () => {
  beforeEach(() => {
    clearHomeReturnTransition();
    clearSavedHomeScrollY();
  });

  it("tracks home return transition flag cleanly", () => {
    expect(hasPendingHomeReturnTransition()).toBe(false);
    markHomeReturnTransition();
    expect(hasPendingHomeReturnTransition()).toBe(true);
    // Reading multiple times (e.g. React StrictMode double initializer) stays true until cleared.
    expect(hasPendingHomeReturnTransition()).toBe(true);
    clearHomeReturnTransition();
    expect(hasPendingHomeReturnTransition()).toBe(false);
  });

  it("saves, consumes once, and clears home scroll position safely", () => {
    expect(consumeHomeScrollY()).toBeNull();

    saveHomeScrollY(640);
    expect(consumeHomeScrollY()).toBe(640);
    expect(consumeHomeScrollY()).toBeNull();

    saveHomeScrollY(-20);
    expect(consumeHomeScrollY()).toBe(0);

    saveHomeScrollY(920);
    clearSavedHomeScrollY();
    expect(consumeHomeScrollY()).toBeNull();
  });
});
