// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe("useLang async dictionary switch", () => {
  beforeEach(() => {
    actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    actEnv.IS_REACT_ACT_ENVIRONMENT = false;
    vi.resetModules();
    document.body.innerHTML = "";
  });

  it("re-renders components after en.ts finishes loading on a live zh -> en switch", async () => {
    vi.resetModules();
    const i18n = await import("@/i18n");
    const { setLang, t, useLang } = i18n;

    function Label() {
      useLang();
      return <span data-testid="label">{t("保密")}</span>;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Label />);
    });
    expect(container.textContent).toBe("保密");

    // 在词典尚未预载时直接在线切英文，验证异步词典加载完成后 useLang 触发二次重绘
    await act(async () => {
      setLang("en");
    });
    await vi.waitFor(
      async () => {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(container.textContent).toBe("Private");
      },
      { timeout: 3000, interval: 10 },
    );

    await act(async () => {
      setLang("zh");
    });
    expect(container.textContent).toBe("保密");

    await act(async () => {
      root.unmount();
    });
  });
});
