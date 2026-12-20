import { describe, expect, it } from "vitest";
import { getExpireTextColor } from "@/utils/expireStatus";

const DAY_MS = 86_400_000;

describe("getExpireTextColor", () => {
  const now = Date.UTC(2026, 0, 1);

  it("uses Apple Blue as the healthy base color for >30 days and long-term nodes", () => {
    expect(getExpireTextColor(new Date(now + 45 * DAY_MS).toISOString(), now)).toBe("var(--accent-500)");
    expect(getExpireTextColor(new Date(now + 4000 * DAY_MS).toISOString(), now)).toBe("var(--accent-500)");
  });

  it("shifts to warning orange at 8-30 days and error red at <=7 days or expired", () => {
    expect(getExpireTextColor(new Date(now + 15 * DAY_MS).toISOString(), now)).toBe("var(--status-warning)");
    expect(getExpireTextColor(new Date(now + 7 * DAY_MS).toISOString(), now)).toBe("var(--status-error)");
    expect(getExpireTextColor(new Date(now - 2 * DAY_MS).toISOString(), now)).toBe("var(--status-error)");
  });

  it("falls back to tertiary text color when expiry is missing", () => {
    expect(getExpireTextColor(null, now)).toBe("var(--text-tertiary)");
    expect(getExpireTextColor("", now)).toBe("var(--text-tertiary)");
  });
});
