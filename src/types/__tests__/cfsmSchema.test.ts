import { describe, expect, it } from "vitest";
import {
  HistoryResponseSchema,
  ServersResponseSchema,
  SiteConfigSchema,
} from "@/types/cfsm";

describe("pure-TS CFSM response schemas", () => {
  it("preserves null optional numbers as undefined instead of coercing to 0", () => {
    const history = HistoryResponseSchema.parse({
      server_id: "node-1",
      records: [
        {
          ts: 1_700_000_000,
          cpu: 12.5,
          disk_read_bps: null,
          disk_write_bps: null,
        },
      ],
    });
    expect(history[0]?.disk_read_bps).toBeUndefined();
    expect(history[0]?.disk_write_bps).toBeUndefined();

    const cfg = SiteConfigSchema.parse({
      sitename: "Demo",
      latency_window: { points: null, hours: null },
    });
    expect(cfg.latency_window?.points).toBeUndefined();
    expect(cfg.latency_window?.hours).toBeUndefined();
  });

  it("coerces loose server arrays and rejects malformed root payloads", () => {
    const parsed = ServersResponseSchema.parse({
      servers: [{ id: "srv-a", name: "Tokyo", cpu: "42.5" }],
    });
    expect(parsed.servers).toHaveLength(1);
    expect(parsed.servers[0]?.id).toBe("srv-a");
    expect(parsed.servers[0]?.cpu).toBe(42.5);

    expect(ServersResponseSchema.safeParse(null).success).toBe(false);
    expect(ServersResponseSchema.safeParse("bad").success).toBe(false);
  });
});
