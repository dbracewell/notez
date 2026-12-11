import { act, render, screen, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";

afterEach(() => {
  clearMocks();
});

function mockAppInfo(info = { name: "Notez", version: "0.1.0" }) {
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "get_app_info") return info;
    throw new Error(`unexpected command: ${cmd}`);
  });
  return calls;
}

describe("<App /> shell", () => {
  it("renders the sidebar (<aside>), editor (<main>) and status bar (<footer>) landmarks", async () => {
    mockAppInfo();
    render(<App />);

    const sidebar = screen.getByTestId("sidebar");
    const editor = screen.getByTestId("editor");
    const statusbar = screen.getByTestId("statusbar");

    expect(sidebar.tagName).toBe("ASIDE");
    expect(editor.tagName).toBe("MAIN");
    expect(statusbar.tagName).toBe("FOOTER");

    await waitFor(() => expect(statusbar).toHaveTextContent(/^Notez v0\.1\.0$/));
  });

  it("shows the empty-state text in the sidebar and editor", async () => {
    mockAppInfo();
    render(<App />);

    expect(screen.getByTestId("sidebar")).toHaveTextContent("No vault open");
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");

    await waitFor(() =>
      expect(screen.getByTestId("statusbar")).toHaveTextContent(/^Notez v0\.1\.0$/),
    );
  });

  it('shows exactly "Notez v0.1.0" in the status bar once get_app_info resolves', async () => {
    const calls = mockAppInfo();
    render(<App />);

    await waitFor(() =>
      expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v0.1.0"),
    );
    expect(calls).toContain("get_app_info");
  });

  it("uses the version reported by the backend", async () => {
    mockAppInfo({ name: "Notez", version: "2.3.4" });
    render(<App />);

    await waitFor(() =>
      expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez v2.3.4"),
    );
  });

  it('falls back to exactly "Notez" when get_app_info rejects, without throwing', async () => {
    let called = false;
    mockIPC((cmd) => {
      if (cmd === "get_app_info") {
        called = true;
        throw "boom";
      }
      throw new Error(`unexpected command: ${cmd}`);
    });

    expect(() => render(<App />)).not.toThrow();

    await waitFor(() => expect(called).toBe(true));
    // Let the rejected promise settle and any state update flush.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByTestId("statusbar").textContent?.trim()).toBe("Notez");
    expect(screen.getByTestId("sidebar")).toHaveTextContent("No vault open");
    expect(screen.getByTestId("editor")).toHaveTextContent("Select or create a note");
  });
});
