/**
 * The build of a module's script, as a Vite configuration: one classic script (`ui/index.js`) and one style sheet (`ui/style.css`), with React, the
 * UI kit and the SDK left out because the dashboard gives them to the script (see {@link MODULE_HOST_EXTERNALS}).
 *
 * ```ts
 * // vite.config.ts of the module's ui project
 * import { defineConfig } from "vite";
 * import { moduleUiBuild } from "@scadex.io/sdk/module-ui/vite";
 * export default defineConfig({ ...moduleUiBuild({ entry: "src/main.tsx", outDir: "../ui" }), plugins: [react(), tailwindcss()] });
 * ```
 */

import { MODULE_HOST_EXTERNALS, MODULE_HOST_GLOBAL } from "./index.js";

export interface ModuleUiBuildOptions {
  /** The script's entry, relative to the project (it calls `registerModuleUi`). */
  entry: string;
  /** Where the script and the style sheet go: the module's `ui` folder. */
  outDir?: string;
  /** More packages to leave out (they must then be on the host global by the same rule). Rarely needed. */
  externals?: Record<string, string>;
}

/** The part of a Vite configuration the build of a module's script needs. Spread it into `defineConfig`. */
export function moduleUiBuild(options: ModuleUiBuildOptions) {
  const externals: Record<string, string> = { ...MODULE_HOST_EXTERNALS, ...options.externals };
  const globals = Object.fromEntries(Object.entries(externals).map(([id, name]) => [id, `${MODULE_HOST_GLOBAL}.${name}`]));
  return {
    // The packages the dashboard gives the script. A page that imports one of them gets the dashboard's copy.
    resolve: { dedupe: ["react", "react-dom"] },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      outDir: options.outDir ?? "dist",
      // The ui folder also holds what the module ships by hand (icons, images, fonts): only the script and the style sheet are replaced.
      emptyOutDir: false,
      cssCodeSplit: false,
      sourcemap: false,
      lib: {
        entry: options.entry,
        formats: ["iife" as const],
        name: "ScadexModuleUi",
        fileName: () => "index.js",
      },
      rollupOptions: {
        external: Object.keys(externals),
        output: {
          globals,
          // one script: a classic script cannot load a chunk of its own
          inlineDynamicImports: true,
          assetFileNames: (asset: { names?: string[]; name?: string }) =>
            (asset.names ?? [asset.name ?? ""]).some(name => name.endsWith(".css")) ? "style.css" : "assets/[name][extname]",
        },
      },
    },
  };
}
