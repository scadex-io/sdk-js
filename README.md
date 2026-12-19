# sdk-js

> Published at https://github.com/scadex-io/sdk-js as a read-only mirror. Questions and bug reports are welcome in its issues; pull requests are not taken there.

`@scadex.io/sdk`: the JavaScript/TypeScript client for a Scadex gateway. A framework-agnostic client (REST and the `/sync` socket),
React hooks, the tag-path and type helpers, and the value formatting the dashboard uses.

| Import | What |
| --- | --- |
| `@scadex.io/sdk` | the client, the types, everything below |
| `@scadex.io/sdk/react` | hooks (`useTag`, `useTags`, `useAlarms`, `useAuth`, ...), React 18 or 19 is an optional peer dependency |
| `@scadex.io/sdk/module-ui` | what a module's pages are written against: `registerModuleUi`, the `ModuleUiContext` a page is given, path helpers (module contract 1.11) |
| `@scadex.io/sdk/module-ui/react` | React helpers for a module's pages: `reactEntry`, `useModuleUi`, `useModuleLocation`, `useModuleSearchParams`, `ModuleLink` |
| `@scadex.io/sdk/module-ui/vite` | `moduleUiBuild`, the Vite configuration that builds a module's pages into one script and one style sheet |
| `@scadex.io/sdk/core` | tag paths, type inheritance, roles: no network, no React |
| `@scadex.io/sdk/format` | tag value formatting and the show-as display modes |

What modules cost the gateway: `client.moduleUsage()` (`GET /api/v1/runtime/modules/usage`, any signed-in role) answers a `ModuleUsageSnapshot`, per module the last
fifteen minutes (a point every ten seconds) and the totals since it started. The counts (requests, tag operations, values, events, documents, files) are exact;
CPU time and memory allocated are attributed to the module's code, since modules share the gateway's process, and are a lower bound.

```bash
pnpm install
pnpm run check-types && pnpm run lint && pnpm run test && pnpm run build
```

Its sibling `scadex.io/sdk` is the .NET module contract; this one is for browsers and Node.

The gateway repository (`platform`) carries this repository as a git submodule at `packages/sdk`, a member of its pnpm workspace, so
the dashboard builds against the source. Outside the workspace a tag `vX.Y.Z` (the version in `package.json`) publishes the package to this
project's npm registry through CI:

```
@scadex.io:registry=https://gitlab.com/api/v4/projects/88980539/packages/npm/
```

## Testing

```bash
pnpm install
pnpm test                # every unit test, once (vitest run)
pnpm run test:coverage   # the same with coverage: a table in the terminal, coverage/lcov.info for tools
pnpm exec vitest run src/client/rest-routes   # one file, or any path that matches
```

No gateway, browser or network is needed: tests stub `fetch`, `WebSocket` and `location`. `pnpm run check-types`, `lint`, `test` and
`build` are what CI runs on every push (`.gitlab-ci.yml`). `coverage/` is not committed.

A test sits next to the file it tests, `src/<area>/<name>.test.ts` (`.tsx` for React), and is left out of the build. Where things are:

| Area | Tests |
| --- | --- |
| `src/core`, `src/format`, `src/types` | pure functions, mostly table-driven (`it.each`): tag paths, type inheritance, `{placeholder}` substitution, roles, value formatting and Show as |
| `src/client/rest-*.test.ts` | the REST client against a stubbed `fetch`: `rest-request` (headers, token, errors, timeouts), `rest-routes` (the table of method, address and body for each call), `rest-mapping` (what is translated to and from the gateway's names) |
| `src/client/websocket*.test.ts`, `replay-mode`, `socket-lifecycle` | the `/sync` socket against a fake `WebSocket` and fake timers: subscriptions, writes and their acknowledgements, reconnecting, replay |
| `src/client/scadex-client.test.ts` | the unified client over both |
| `src/react/*.test.tsx` | the hooks and providers, rendered in jsdom with `test-support/render-hook.ts` |
| `src/index.test.ts` | the names the package exports, so a removed export is a decision and not an accident |

Adding a test:

- Name it `<what it covers>.test.ts` beside the source. It runs in Node; a test that needs a DOM (every React one) puts
  `// @vitest-environment jsdom` on its first line.
- Replace the outside world with `vi.stubGlobal("fetch", ...)`, `vi.stubGlobal("WebSocket", FakeSocket)` and so on, and undo it in
  `afterEach(() => vi.unstubAllGlobals())`. Use `vi.useFakeTimers()` for anything that waits (write timeouts, the 3 s reconnect, the 30 s
  alarm resync) and `vi.useRealTimers()` afterwards. Never let a test call a real gateway.
- For a hook, `renderHook` from `test-support/render-hook.ts` (outside `src/`, so it is not built or published); call its `cleanup()` in `afterEach`.
  It renders with this package's own React: `@testing-library/react` does not work here, since inside the platform workspace it resolves a
  react-dom of its own and the hooks fail with "Invalid hook call".
- Say what happens, and what the person or the gateway would see, in the test's name: "refuses to write while a replay is on", not "write returns rejected promise".
- A bug found while testing is written as `it.fails("what should happen", ...)` with a comment, so the suite stays green and turns red
  (asking for the `.fails` to be taken off) when the bug is fixed.
- `pnpm run check-types` does not look at test files (they are excluded from `tsconfig.json`), so a type error in a test only shows when the editor does.

## Before this repository is made public

Its history was carved out of the gateway's repository. Read it for anything that is not meant to be public, and put real licence terms in
`LICENSE` (the text is a placeholder until the terms are chosen).

## Licence

Apache License 2.0: see `LICENSE` and `NOTICE`. Copyright 2026 scadex.io.
