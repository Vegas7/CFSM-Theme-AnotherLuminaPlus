import { getExpireDaysRemaining } from "@/utils/format";
import { DEFAULT_RENEWAL_REMINDER_DAYS } from "@/utils/renewalReminder";

const CRITICAL_EXPIRY_DAYS = 3;

function expireHeatColor(daysRemaining: number, warningDays: number): string {
  if (daysRemaining < 0) {
    return "var(--status-error)";
  }

  if (warningDays <= 0 || daysRemaining > warningDays) {
    return "var(--text-primary)";
  }

  if (daysRemaining <= CRITICAL_EXPIRY_DAYS) {
    return "var(--status-error)";
  }

  return "var(--status-warning)";
}

export function getExpireTextColor(
  iso: string | null | undefined,
  now = Date.now(),
  warningDays = DEFAULT_RENEWAL_REMINDER_DAYS,
): string {
  const daysRemaining = getExpireDaysRemaining(iso, now);
  if (daysRemaining == null) return "var(--text-tertiary)";
  return expireHeatColor(daysRemaining, warningDays);
}
