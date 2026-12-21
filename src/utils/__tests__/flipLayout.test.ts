import { describe, expect, it } from "vitest";
import {
  computeFlipPlan,
  selectLeavingItems,
  type FlipItemRect,
  type FlipSnapshot,
} from "@/utils/flipLayout";

function rect(uuid: string, left: number, top: number, visible = true): FlipItemRect {
  return {
    uuid,
    left,
    top,
    relLeft: left,
    relTop: top,
    width: 320,
    height: 220,
    visible,
  };
}

describe("flipLayout", () => {
  it("keeps only visible leaving items for exit animation and drops off-screen leaving items immediately", () => {
    const visibleItems = [rect("a", 0, 100, true), rect("b", 340, 100, true)];
    const offscreen = rect("c", 0, 2400, false);
    const snapshot: FlipSnapshot = {
      id: 1,
      rects: new Map([
        ["a", visibleItems[0]!],
        ["b", visibleItems[1]!],
        ["c", offscreen],
      ]),
      visibleItems,
    };

    const leaving = selectLeavingItems(snapshot, ["a"]);
    expect(leaving.map((item) => item.uuid)).toEqual(["b"]);
  });

  it("computes FLIP deltas for moved surviving cards, skips stationary cards, and marks new visible cards as entering", () => {
    const a = rect("a", 0, 100, true);
    const b = rect("b", 340, 100, true);
    const d = rect("d", 680, 100, true);
    const snapshot: FlipSnapshot = {
      id: 2,
      rects: new Map([
        ["a", a],
        ["b", b],
        ["d", d],
      ]),
      visibleItems: [a, b, d],
    };

    const afterRects = new Map([
      // a stayed put
      ["a", { left: 0, top: 100, bottom: 320 }],
      // d glided left into b's slot
      ["d", { left: 340, top: 100, bottom: 320 }],
      // e is newly entering on screen
      ["e", { left: 680, top: 100, bottom: 320 }],
      // f is newly entering far below viewport
      ["f", { left: 0, top: 2800, bottom: 3020 }],
    ]);

    const plan = computeFlipPlan(snapshot, ["a", "d", "e", "f"], afterRects, 900);
    expect(plan.moving).toEqual([{ uuid: "d", dx: 340, dy: 0 }]);
    expect(plan.entering).toEqual(["e"]);
  });
});
