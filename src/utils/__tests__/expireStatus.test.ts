import { describe, expect, it } from "vitest";
import { getExpireTextColor } from "@/utils/expireStatus";

const DAY_MS = 86_400_000;

describe("getExpireTextColor", () => {
  const now = Date.UTC(2026, 0, 1);

  it("stays primary text color outside the default 7-day renewal reminder window", () => {
    expect(getExpireTextColor(new Date(now + 15 * DAY_MS).toISOString(), now)).toBe("var(--text-primary)");
    expect(getExpireTextColor(new Date(now + 45 * DAY_MS).toISOString(), now)).toBe("var(--text-primary)");
    expect(getExpireTextColor(new Date(now + 4000 * DAY_MS).toISOString(), now)).toBe("var(--text-primary)");
  });

  it("shifts to warning orange inside the reminder window and error red at <=3 days or expired", () => {
    expect(getExpireTextColor(new Date(now + 7 * DAY_MS).toISOString(), now)).toBe("var(--status-warning)");
    expect(getExpireTextColor(new Date(now + 4 * DAY_MS).toISOString(), now)).toBe("var(--status-warning)");
    expect(getExpireTextColor(new Date(now + 3 * DAY_MS).toISOString(), now)).toBe("var(--status-error)");
    expect(getExpireTextColor(new Date(now - 2 * DAY_MS).toISOString(), now)).toBe("var(--status-error)");
  });

  it("follows custom renewalReminderDays thresholds and respects 0 (disabled)", () => {
    expect(getExpireTextColor(new Date(now + 15 * DAY_MS).toISOString(), now, 14)).toBe("var(--text-primary)");
    expect(getExpireTextColor(new Date(now + 10 * DAY_MS).toISOString(), now, 14)).toBe("var(--status-warning)");
    expect(getExpireTextColor(new Date(now + 3 * DAY_MS).toISOString(), now, 14)).toBe("var(--status-error)");

    expect(getExpireTextColor(new Date(now + 3 * DAY_MS).toISOString(), now, 2)).toBe("var(--text-primary)");
    expect(getExpireTextColor(new Date(now + 2 * DAY_MS).toISOString(), now, 2)).toBe("var(--status-error)");

    expect(getExpireTextColor(new Date(now + 2 * DAY_MS).toISOString(), now, 0)).toBe("var(--text-primary)");
    expect(getExpireTextColor(new Date(now - 1 * DAY_MS).toISOString(), now, 0)).toBe("var(--status-error)");
  });

  it("falls back to tertiary text color when expiry is missing", () => {
    expect(getExpireTextColor(null, now)).toBe("var(--text-tertiary)");
    expect(getExpireTextColor("", now)).toBe("var(--text-tertiary)");
  });
});
