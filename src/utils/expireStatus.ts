import { getExpireDaysRemaining } from "@/utils/format";

function expireHeatColor(daysRemaining: number): string {
  if (daysRemaining <= 7) {
    return "var(--status-error)";
  }

  if (daysRemaining <= 30) {
    return "var(--status-warning)";
  }

  return "var(--accent-500)";
}

export function getExpireTextColor(iso: string | null | undefined, now = Date.now()): string {
  const daysRemaining = getExpireDaysRemaining(iso, now);
  if (daysRemaining == null) return "var(--text-tertiary)";
  return expireHeatColor(daysRemaining);
}
