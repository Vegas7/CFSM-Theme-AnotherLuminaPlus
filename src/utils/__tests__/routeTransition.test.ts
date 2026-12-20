import { afterEach, describe, expect, it } from "vitest";
import {
  clearHomeReturnTransition,
  hasPendingHomeReturnTransition,
  markHomeReturnTransition,
} from "@/utils/routeTransition";

describe("routeTransition", () => {
  afterEach(() => clearHomeReturnTransition());

  it("starts false on cold load and flips true once a subpage mounts until cleared", () => {
    expect(hasPendingHomeReturnTransition()).toBe(false);

    markHomeReturnTransition();
    expect(hasPendingHomeReturnTransition()).toBe(true);
    // Reading multiple times (e.g. React StrictMode double initializer) stays true until cleared.
    expect(hasPendingHomeReturnTransition()).toBe(true);

    clearHomeReturnTransition();
    expect(hasPendingHomeReturnTransition()).toBe(false);
  });
});
