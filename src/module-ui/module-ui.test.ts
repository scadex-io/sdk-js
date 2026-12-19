import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MODULE_HOST_EXTERNALS, MODULE_HOST_GLOBAL, MODULE_UI_GLOBAL, moduleSegments, moduleTarget, parseModuleTarget, registerModuleUi, underModulePath,
  type ModuleUiEntry,
} from "./index.js";
import { moduleUiBuild } from "./vite.js";

describe("registering a module's pages", () => {
  afterEach(() => { delete (globalThis as Record<string, unknown>)[MODULE_UI_GLOBAL]; });

  it("hands the entry to the dashboard's registry under the module's id", () => {
    const register = vi.fn();
    (globalThis as Record<string, unknown>)[MODULE_UI_GLOBAL] = { register };
    const entry: ModuleUiEntry = { mount: () => undefined };

    registerModuleUi("io.acme.crm", entry);

    expect(register).toHaveBeenCalledWith("io.acme.crm", entry);
  });

  it("says what is wrong when the script is not loaded by the dashboard", () => {
    expect(() => registerModuleUi("io.acme.crm", { mount: () => undefined })).toThrow(/loaded by the SCADEx dashboard/);
  });

  it("is not fooled by a registry that cannot register", () => {
    (globalThis as Record<string, unknown>)[MODULE_UI_GLOBAL] = {};

    expect(() => registerModuleUi("io.acme.crm", { mount: () => undefined })).toThrow(/loaded by the SCADEx dashboard/);
  });
});

describe("paths inside a module", () => {
  it.each([
    ["/accounts", "/accounts", ""],
    ["accounts", "/accounts", ""],
    ["/accounts/42?tab=orders", "/accounts/42", "?tab=orders"],
    ["/accounts/?a=1&b=2", "/accounts", "?a=1&b=2"],
    ["/accounts#top", "/accounts", ""],
    ["/", "/", ""],
    ["?x=1", "/", "?x=1"],
  ])("splits %s into a path and a query", (to, path, search) => {
    expect(parseModuleTarget(to)).toEqual({ path, search });
  });

  it("does not let a target climb out of the module or name another site", () => {
    expect(parseModuleTarget("/a/../../b").path).toBe("/b");
    expect(parseModuleTarget("//evil.example/x").path).toBe("/x");
    expect(parseModuleTarget("https://evil.example/x").path).toBe("/https://evil.example/x");
  });

  it("puts a path and a query back together", () => {
    expect(moduleTarget({ path: "/a", search: "?b=1" })).toBe("/a?b=1");
    expect(moduleTarget({ path: "/a", search: "" })).toBe("/a");
  });

  it.each([
    ["/accounts", "/accounts", true],
    ["/accounts/42", "/accounts", true],
    ["/accountsx", "/accounts", false],
    ["/", "/", true],
    ["/accounts", "/", false],
    ["/a", "/a/b", false],
  ])("%s is under %s: %s", (path, section, expected) => {
    expect(underModulePath(path, section)).toBe(expected);
  });

  it("splits a path into decoded segments and keeps what cannot be decoded", () => {
    expect(moduleSegments("/accounts/a%20b/42")).toEqual(["accounts", "a b", "42"]);
    expect(moduleSegments("/")).toEqual([]);
    expect(moduleSegments("/bad/%E0%A4%A")).toEqual(["bad", "%E0%A4%A"]);
  });
});

describe("the build of a module's script", () => {
  const build = moduleUiBuild({ entry: "src/main.tsx", outDir: "../ui" });

  it("is one classic script, in the module's ui folder", () => {
    expect(build.build.lib.formats).toEqual(["iife"]);
    expect(build.build.lib.fileName()).toBe("index.js");
    expect(build.build.outDir).toBe("../ui");
    expect(build.build.rollupOptions.output.inlineDynamicImports).toBe(true);
    expect(build.build.cssCodeSplit).toBe(false);
  });

  it("leaves out what the dashboard gives the script, and says where on the host's global each is", () => {
    expect(build.build.rollupOptions.external).toEqual(Object.keys(MODULE_HOST_EXTERNALS));
    expect(build.build.rollupOptions.output.globals.react).toBe(`${MODULE_HOST_GLOBAL}.react`);
    expect(build.build.rollupOptions.output.globals["react/jsx-runtime"]).toBe(`${MODULE_HOST_GLOBAL}.jsxRuntime`);
    expect(build.build.rollupOptions.output.globals["@scadex.io/ui"]).toBe(`${MODULE_HOST_GLOBAL}.ui`);
    expect(build.build.rollupOptions.output.globals["@scadex.io/module-kit"]).toBe(`${MODULE_HOST_GLOBAL}.kit`);
  });

  it("names the style sheet style.css whatever the build calls it", () => {
    const name = build.build.rollupOptions.output.assetFileNames;

    expect(name({ names: ["whatever-hash.css"] })).toBe("style.css");
    expect(name({ name: "module.css" })).toBe("style.css");
    expect(name({ names: ["font.woff2"] })).toBe("assets/[name][extname]");
    expect(name({})).toBe("assets/[name][extname]");
  });

  it("takes more externals when asked", () => {
    const more = moduleUiBuild({ entry: "x", externals: { "lodash-es": "lodash" } });

    expect(more.build.rollupOptions.external).toContain("lodash-es");
    expect(more.build.rollupOptions.output.globals["lodash-es"]).toBe(`${MODULE_HOST_GLOBAL}.lodash`);
    expect(more.build.outDir).toBe("dist");
  });
});
