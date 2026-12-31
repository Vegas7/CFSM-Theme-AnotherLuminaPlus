import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { CalendarClock, X } from "lucide-react";
import { useHourlyClock } from "@/hooks/useClock";
import { useDismissablePopover } from "@/hooks/useDismissablePopover";
import { usePriceVisibility } from "@/hooks/usePriceVisibility";
import {
  DEFAULT_RENEWAL_REMINDER_DAYS,
  EMPTY_RENEWAL_REMINDER_PREFERENCES,
  formatRenewalReminderExpiry,
  getRenewalReminders,
  getVisibleRenewalReminders,
  RENEWAL_SNOOZE_DAYS,
  RENEWAL_SNOOZE_MS,
  type RenewalReminderPreferences,
  type RenewalReminderSource,
} from "@/utils/renewalReminder";
import { t, useLang } from "@/i18n";

const STORAGE_KEY = "lumina-renewal-reminders-v1";
const MAX_VISIBLE_ROWS = 4;

function readPreferences(): RenewalReminderPreferences {
  if (typeof window === "undefined") return EMPTY_RENEWAL_REMINDER_PREFERENCES;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as Partial<RenewalReminderPreferences> | null;
    return {
      dismissedCycles: Array.isArray(parsed?.dismissedCycles) ? parsed!.dismissedCycles : [],
      snoozedUntil:
        parsed?.snoozedUntil && typeof parsed.snoozedUntil === "object"
          ? parsed.snoozedUntil
          : {},
    };
  } catch {
    return EMPTY_RENEWAL_REMINDER_PREFERENCES;
  }
}

function storePreferences(value: RenewalReminderPreferences) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // quota exceeded or private mode
  }
}

export const RenewalReminder = memo(function RenewalReminder({
  nodes,
  warningDays = DEFAULT_RENEWAL_REMINDER_DAYS,
  onOpenChange,
  children,
}: {
  nodes: RenewalReminderSource[];
  warningDays?: number;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<"left" | "right">("left");
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const clock = useHourlyClock();
  const [preferences, setPreferences] = useState(readPreferences);
  const { isPriceVisible } = usePriceVisibility();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const shouldAutoFocusRef = useRef(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const panelId = useId();
  const titleId = useId();
  const lang = useLang();
  const reminders = useMemo(
    () => getRenewalReminders(nodes, clock, { requireOnlineForExpired: true, warningDays }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 里面的文案按界面语言生成，切语言要重算
    [clock, nodes, warningDays, lang],
  );
  const visibleReminders = useMemo(
    () => getVisibleRenewalReminders(reminders, preferences, clock),
    [clock, preferences, reminders],
  );

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setPanelPos(null);
      return;
    }

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      // 窄屏下交给 CSS 底部固定抽屉布局（@media (max-width: 520px)），不写内联 top/left。
      if (window.innerWidth <= 520) {
        setPanelPos(null);
        return;
      }
      const rect = trigger.getBoundingClientRect();
      const margin = 16;
      const gap = 8;
      const panelWidth = panelRef.current?.offsetWidth || Math.min(360, window.innerWidth - margin * 2);
      const panelHeight = panelRef.current?.offsetHeight || 0;
      const canAlignLeft = rect.left + panelWidth <= window.innerWidth - margin;
      const nextAlign: "left" | "right" = canAlignLeft ? "left" : "right";
      const rawLeft = nextAlign === "left" ? rect.left : rect.right - panelWidth;
      const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - margin - panelWidth));
      let top = rect.bottom + gap;
      if (panelHeight > 0 && top + panelHeight > window.innerHeight - margin) {
        const aboveTop = rect.top - gap - panelHeight;
        if (aboveTop >= margin) top = aboveTop;
      }
      setAlign(nextAlign);
      setPanelPos({ top, left });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, visibleReminders.length]);

  const handleMouseEnter = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    openTimerRef.current = window.setTimeout(() => {
      setOpen(true);
      onOpenChange?.(true);
    }, 120);
  };

  const handleMouseLeave = () => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      onOpenChange?.(false);
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const popoverRefs = useMemo(() => [rootRef, panelRef], []);
  const handleDismiss = useCallback(
    (viaEscape: boolean) => {
      setOpen(false);
      onOpenChange?.(false);
      if (viaEscape) {
        const focusable = triggerRef.current?.querySelector<HTMLElement>("a, button");
        (focusable ?? triggerRef.current)?.focus();
      }
    },
    [onOpenChange],
  );
  useDismissablePopover({ open, refs: popoverRefs, onDismiss: handleDismiss });

  useEffect(() => {
    if (!open || !shouldAutoFocusRef.current) return;
    shouldAutoFocusRef.current = false;
    const frame = requestAnimationFrame(() => {
      closeRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // 临期列表清空时（例如跨标签页同步忽略或节点状态变化），主动复位展开态与父级状态。
  useEffect(() => {
    if (visibleReminders.length === 0 && open) {
      setOpen(false);
      onOpenChange?.(false);
    }
  }, [onOpenChange, open, visibleReminders.length]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setPreferences(readPreferences());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const updatePreferences = (next: RenewalReminderPreferences) => {
    setPreferences(next);
    storePreferences(next);
  };

  const closeAndRestoreFocus = () => {
    setOpen(false);
    onOpenChange?.(false);
    if (triggerRef.current instanceof HTMLElement) {
      const focusable = triggerRef.current.querySelector<HTMLElement>("a, button");
      (focusable ?? triggerRef.current).focus();
    }
  };

  const snooze = () => {
    const until = Date.now() + RENEWAL_SNOOZE_MS;
    updatePreferences({
      ...preferences,
      snoozedUntil: {
        ...preferences.snoozedUntil,
        ...Object.fromEntries(visibleReminders.map((item) => [item.cycleKey, until])),
      },
    });
    closeAndRestoreFocus();
  };

  const dismissCurrentCycles = () => {
    const dismissed = new Set(preferences.dismissedCycles);
    const snoozedUntil = { ...preferences.snoozedUntil };
    for (const item of visibleReminders) {
      dismissed.add(item.cycleKey);
      delete snoozedUntil[item.cycleKey];
    }
    updatePreferences({ dismissedCycles: [...dismissed], snoozedUntil });
    closeAndRestoreFocus();
  };

  // 只有存在未忽略的临期节点时才渲染弹窗；无临期设备时直接渲染 children 或 null
  if (visibleReminders.length === 0) {
    return children ? <>{children}</> : null;
  }

  const rows = visibleReminders.slice(0, MAX_VISIBLE_ROWS);
  const hiddenCount = visibleReminders.length - rows.length;

  const isInsideReminder = (target: EventTarget | null) =>
    target instanceof Node &&
    (rootRef.current?.contains(target) === true || panelRef.current?.contains(target) === true);

  const panelStyle: CSSProperties | undefined = panelPos
    ? { top: `${panelPos.top}px`, left: `${panelPos.left}px`, right: "auto" }
    : undefined;

  return (
    <div
      className="renewal-reminder shadcn-hover-card-root inline-flex items-center"
      ref={rootRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleMouseEnter}
      onBlurCapture={(e) => {
        if (!isInsideReminder(e.relatedTarget)) {
          handleMouseLeave();
        }
      }}
    >
      {children ? (
        <div ref={triggerRef as React.RefObject<HTMLDivElement>} className="relative inline-flex items-center justify-center">
          {children}
          <span className="renewal-reminder-dot" aria-hidden />
        </div>
      ) : (
        <button
          ref={triggerRef as React.RefObject<HTMLButtonElement>}
          type="button"
          className="overview-card-action renewal-reminder-trigger"
          aria-label={t("{n} 个续费提醒", { n: visibleReminders.length })}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          title={t("{n} 个续费提醒", { n: visibleReminders.length })}
          onClick={() => {
            const next = !open;
            shouldAutoFocusRef.current = next;
            setOpen(next);
            onOpenChange?.(next);
          }}
        >
          <CalendarClock size={15} aria-hidden />
          <span className="renewal-reminder-dot" aria-hidden />
        </button>
      )}

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <section
            ref={panelRef}
            id={panelId}
            className={`renewal-reminder-panel shadcn-hover-card is-align-${align}`}
            style={panelStyle}
            role="dialog"
            aria-labelledby={titleId}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            onFocusCapture={handleMouseEnter}
            onBlurCapture={(e) => {
              if (!isInsideReminder(e.relatedTarget)) {
                handleMouseLeave();
              }
            }}
          >
            <header className="renewal-reminder-head">
              <div>
                <div className="renewal-reminder-title-line">
                  <h2 id={titleId}>{t("续费提醒")}</h2>
                  <span className="renewal-reminder-count">{visibleReminders.length}</span>
                </div>
                <p>{t("{n} 台服务器将在 {days} 天内到期", { n: visibleReminders.length, days: warningDays })}</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                className="renewal-reminder-close"
                aria-label={t("关闭续费提醒")}
                title={t("关闭")}
                onClick={closeAndRestoreFocus}
              >
                <X size={15} aria-hidden />
              </button>
            </header>

            <div className="renewal-reminder-list">
              {rows.map((item) => (
                <div className="renewal-reminder-row" key={item.cycleKey}>
                  <div className="renewal-reminder-row-main">
                    <strong title={item.name}>{item.name}</strong>
                    <span>{formatRenewalReminderExpiry(item.daysRemaining)}</span>
                    {isPriceVisible && item.priceLabel && <span>{item.priceLabel}</span>}
                  </div>
                  <span className="renewal-reminder-status" data-tone={item.tone}>
                    {item.statusLabel}
                  </span>
                </div>
              ))}
              {hiddenCount > 0 && (
                <p className="renewal-reminder-more">{t("还有 {n} 台临期服务器", { n: hiddenCount })}</p>
              )}
            </div>

            <footer className="renewal-reminder-actions">
              <Link
                to="/assets"
                className="renewal-reminder-detail"
                onClick={() => {
                  setOpen(false);
                  onOpenChange?.(false);
                }}
              >
                {t("查看详情")}
              </Link>
              <div className="renewal-reminder-btn-group" role="group" aria-label={t("提醒操作")}>
                <button type="button" className="renewal-reminder-later" onClick={snooze}>
                  {t("{n} 天后提醒", { n: RENEWAL_SNOOZE_DAYS })}
                </button>
                <button
                  type="button"
                  className="renewal-reminder-dismiss"
                  onClick={dismissCurrentCycles}
                >
                  {t("本周期不再提醒")}
                </button>
              </div>
            </footer>
          </section>,
          document.body,
        )}
    </div>
  );
});
