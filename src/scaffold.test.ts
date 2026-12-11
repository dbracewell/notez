// @vitest-environment node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import viteConfigExport from "../vite.config";

const root = fileURLToPath(new URL("..", import.meta.url));
const p = (rel: string) => `${root}${rel}`;
const readText = (rel: string) => readFileSync(p(rel), "utf8");
const readJson = (rel: string): any => JSON.parse(readText(rel));

/** Major version of a semver range such as "^2.1.0", "~19.0.0" or "2". */
function major(range: string | undefined): number | undefined {
  const m = range?.match(/(\d+)/);
  return m ? Number(m[1]) : undefined;
}

describe("package.json", () => {
  const pkg = readJson("package.json");
  const deps: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies };

  it("identifies the notez private ESM package", () => {
    expect(pkg.name).toBe("notez");
    expect(pkg.private).toBe(true);
    expect(pkg.type).toBe("module");
  });

  it("defines the dev, build, test and tauri scripts", () => {
    expect(typeof pkg.scripts?.dev).toBe("string");
    expect(pkg.scripts?.build).toBe("tsc -b && vite build");
    expect(pkg.scripts?.test).toBe("vitest run");
    expect(pkg.scripts?.tauri).toBe("tauri");
  });

  it("pins the agreed framework major versions", () => {
    expect(major(deps["@tauri-apps/api"])).toBe(2);
    expect(major(deps["@tauri-apps/cli"])).toBe(2);
    expect(major(deps["react"])).toBe(19);
    expect(major(deps["react-dom"])).toBe(19);
    expect(major(deps["vite"])).toBe(8);
    expect(major(deps["typescript"])).toBe(6);
    expect(deps["@vitejs/plugin-react"]).toBeDefined();
    expect(deps["vitest"]).toBeDefined();
    expect(deps["jsdom"]).toBeDefined();
    expect(deps["@testing-library/react"]).toBeDefined();
    expect(deps["@testing-library/jest-dom"]).toBeDefined();
  });

  it("adds no Tauri plugins yet", () => {
    expect(Object.keys(deps).filter((d) => d.startsWith("@tauri-apps/plugin-"))).toEqual([]);
  });

  it("uses pnpm only (pnpm-lock.yaml, no npm/yarn lockfiles)", () => {
    expect(existsSync(p("pnpm-lock.yaml"))).toBe(true);
    expect(existsSync(p("package-lock.json"))).toBe(false);
    expect(existsSync(p("yarn.lock"))).toBe(false);
  });
});

describe(".gitignore", () => {
  it("ignores node_modules/, dist/ and src-tauri/target/", () => {
    const lines = readText(".gitignore")
      .split(/\r?\n/)
      .map((l) => l.trim());
    expect(lines).toContain("node_modules/");
    expect(lines).toContain("dist/");
    expect(lines).toContain("src-tauri/target/");
  });

  it("does not ignore scaffold source files (e.g. the Python template's `lib/` rule must not hide src/lib/)", () => {
    const mustBeTracked = [
      "src/lib/ipc.ts",
      "src/lib/ipc.test.ts",
      "src/App.tsx",
      "src/main.tsx",
      "src/test/setup.ts",
      "src-tauri/build.rs",
      "src-tauri/Cargo.lock",
      "src-tauri/src/lib.rs",
      "src-tauri/src/commands/app.rs",
      "src-tauri/capabilities/default.json",
      "pnpm-lock.yaml",
    ];
    // `git check-ignore` prints every path that IS ignored (exit 1 when none are).
    const result = spawnSync("git", ["check-ignore", "--no-index", ...mustBeTracked], {
      cwd: root,
      encoding: "utf8",
    });
    expect(result.error).toBeUndefined();
    const ignored = result.stdout.split(/\r?\n/).filter(Boolean);
    expect(ignored).toEqual([]);
  });
});

describe("src-tauri/tauri.conf.json", () => {
  const conf = readJson("src-tauri/tauri.conf.json");

  it("sets product name, version and identifier", () => {
    expect(conf.productName).toBe("Notez");
    expect(conf.version).toBe("0.1.0");
    expect(conf.identifier).toBe("app.notez.desktop");
  });

  it("configures the build to use the Vite dev server and dist output", () => {
    expect(conf.build.devUrl).toBe("http://localhost:1420");
    expect(conf.build.frontendDist).toBe("../dist");
    expect(conf.build.beforeDevCommand).toBe("pnpm dev");
    expect(conf.build.beforeBuildCommand).toBe("pnpm build");
  });

  it("declares exactly one main window with the agreed size", () => {
    expect(conf.app.windows).toHaveLength(1);
    expect(conf.app.windows[0]).toMatchObject({
      label: "main",
      title: "Notez",
      width: 1200,
      height: 800,
      minWidth: 800,
      minHeight: 600,
    });
  });

  it("does not enable dangerous remote IPC access", () => {
    expect(JSON.stringify(conf)).not.toContain("dangerousRemoteDomainIpcAccess");
  });
});

describe("src-tauri/capabilities/default.json", () => {
  const cap = readJson("src-tauri/capabilities/default.json");

  it("is the default capability for the main window", () => {
    expect(cap.identifier).toBe("default");
    expect(cap.windows).toEqual(["main"]);
  });

  it("grants only core:default (least privilege)", () => {
    expect(cap.permissions).toEqual(["core:default"]);
  });
});

describe("vite.config.ts", () => {
  it("serves on port 1420 with strictPort", async () => {
    const resolved =
      typeof viteConfigExport === "function"
        ? await (viteConfigExport as (env: unknown) => unknown)({ command: "serve", mode: "test" })
        : await viteConfigExport;
    const server = (resolved as any).server;
    expect(server.port === 1420 && server.strictPort === true).toBe(true);
  });
});

describe("Rust crate layout", () => {
  /** Body of a `[name]` table in Cargo.toml (up to the next table header). */
  function cargoSection(name: string): string {
    const cargo = readText("src-tauri/Cargo.toml");
    const sections = cargo.split(/^(?=\[)/m);
    return sections.find((s) => s.startsWith(`[${name}]`)) ?? "";
  }

  it("Cargo.toml sets version 0.1.0, lib name notez_lib and tauri 2", () => {
    expect(cargoSection("package")).toMatch(/^version\s*=\s*"0\.1\.0"\s*$/m);
    expect(cargoSection("lib")).toMatch(/^name\s*=\s*"notez_lib"\s*$/m);
    const deps = cargoSection("dependencies");
    expect(deps).toMatch(/^tauri\s*=\s*(?:"2[^"]*"|\{[^}]*version\s*=\s*"2[^"]*")/m);
    expect(deps).toMatch(/^serde\s*=/m);
    expect(deps).toMatch(/^serde_json\s*=/m);
  });

  it("Cargo.toml adds no Tauri plugins yet", () => {
    expect(readText("src-tauri/Cargo.toml")).not.toMatch(/tauri-plugin-/);
  });

  it("main.rs only delegates to notez_lib::run()", () => {
    expect(readText("src-tauri/src/main.rs")).toMatch(/notez_lib::run\(\)/);
  });

  it("lib.rs exposes run() and registers get_app_info via generate_handler!", () => {
    const lib = readText("src-tauri/src/lib.rs");
    expect(lib).toMatch(/pub fn run\(\)/);
    expect(lib).toMatch(/mod commands;/);
    expect(lib).toMatch(/generate_handler!\[[^\]]*commands::app::get_app_info[^\]]*\]/);
  });

  it("commands/mod.rs declares the app command module", () => {
    expect(readText("src-tauri/src/commands/mod.rs")).toMatch(/pub mod app;/);
  });

  it("commands/app.rs defines AppInfo, app_info() and the get_app_info command", () => {
    const app = readText("src-tauri/src/commands/app.rs");
    expect(app).toMatch(/#\[serde\(rename_all\s*=\s*"camelCase"\)\]/);
    expect(app).toMatch(/pub struct AppInfo/);
    expect(app).toMatch(/pub fn app_info\(\)\s*->\s*AppInfo/);
    expect(app).toMatch(/#\[tauri::command\]\s*pub fn get_app_info\(\)\s*->\s*AppInfo/);
  });
});

describe("frontend conventions", () => {
  it("App.tsx does not call Tauri APIs directly (only src/lib/ipc.ts does)", () => {
    expect(readText("src/App.tsx")).not.toMatch(/@tauri-apps\//);
  });

  it("src/lib/ipc.ts is the module that calls invoke()", () => {
    const ipc = readText("src/lib/ipc.ts");
    expect(ipc).toMatch(/from\s+["']@tauri-apps\/api\/core["']/);
    expect(ipc).toMatch(/invoke(<[^>]*>)?\(\s*["']get_app_info["']\s*\)/);
  });
});
