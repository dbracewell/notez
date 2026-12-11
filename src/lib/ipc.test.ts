import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import { type AppInfo, getAppInfo } from "./ipc";

afterEach(() => {
  clearMocks();
});

type Call = { cmd: string; payload: unknown };

describe("getAppInfo()", () => {
  it('invokes "get_app_info" with no args and resolves to the backend AppInfo', async () => {
    const calls: Call[] = [];
    mockIPC((cmd, payload) => {
      calls.push({ cmd, payload });
      if (cmd === "get_app_info") return { name: "Notez", version: "0.1.0" };
      throw new Error(`unexpected command: ${cmd}`);
    });

    const info: AppInfo = await getAppInfo();

    expect(info).toEqual({ name: "Notez", version: "0.1.0" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cmd).toBe("get_app_info");
    // invoke(cmd) with no args: the mock receives no payload, or an empty one.
    expect(calls[0]?.payload ?? {}).toEqual({});
  });

  it("returns whatever the backend reports (no hard-coded values)", async () => {
    mockIPC((cmd) => {
      if (cmd === "get_app_info") return { name: "Notez", version: "9.8.7" };
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(getAppInfo()).resolves.toEqual({ name: "Notez", version: "9.8.7" });
  });

  it("passes rejections through instead of swallowing them", async () => {
    mockIPC((cmd) => {
      if (cmd === "get_app_info") throw "boom";
      throw new Error(`unexpected command: ${cmd}`);
    });

    await expect(getAppInfo()).rejects.toBe("boom");
  });
});
