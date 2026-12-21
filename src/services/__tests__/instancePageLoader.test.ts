import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getLoadRecordsMock = vi.fn();
const getPingRecordsMock = vi.fn();

vi.mock("@/services/api", () => ({
  getLoadRecords: (...args: unknown[]) => getLoadRecordsMock(...args),
  getPingRecords: (...args: unknown[]) => getPingRecordsMock(...args),
}));

vi.mock("@/pages/Instance", () => ({
  Instance: () => null,
}));

import {
  DEFAULT_INSTANCE_LOAD_QUERY_HOURS,
  DEFAULT_INSTANCE_PING_HOURS,
  getLoadedInstancePage,
  loadInstancePage,
  prefetchInstanceHistory,
  resetInstancePageLoaderForTest,
} from "@/services/instancePageLoader";

describe("instancePageLoader", () => {
  beforeEach(() => {
    resetInstancePageLoaderForTest();
    getLoadRecordsMock.mockReset();
    getPingRecordsMock.mockReset();
  });

  it("caches the resolved Instance module for synchronous route rendering", async () => {
    expect(getLoadedInstancePage()).toBeNull();
    const first = loadInstancePage();
    const second = loadInstancePage();
    expect(second).toBe(first);

    const mod = await first;
    expect(getLoadedInstancePage()).toBe(mod);
  });

  it("prefetches both load and ping history with matching query keys when ping chart is enabled", async () => {
    getLoadRecordsMock.mockResolvedValue({ count: 0, records: [] });
    getPingRecordsMock.mockResolvedValue({ count: 0, records: [], tasks: [], stats: [] });

    const queryClient = new QueryClient();
    prefetchInstanceHistory(queryClient, "srv-1", true);

    await vi.waitFor(() => {
      expect(getLoadRecordsMock).toHaveBeenCalledWith(
        "srv-1",
        DEFAULT_INSTANCE_LOAD_QUERY_HOURS,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(getPingRecordsMock).toHaveBeenCalledWith(
        "srv-1",
        DEFAULT_INSTANCE_PING_HOURS,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });
  });

  it("skips ping history prefetch when ping chart is disabled", async () => {
    getLoadRecordsMock.mockResolvedValue({ count: 0, records: [] });

    const queryClient = new QueryClient();
    prefetchInstanceHistory(queryClient, "srv-2", false);

    await vi.waitFor(() => {
      expect(getLoadRecordsMock).toHaveBeenCalledTimes(1);
    });
    expect(getPingRecordsMock).not.toHaveBeenCalled();
  });
});
