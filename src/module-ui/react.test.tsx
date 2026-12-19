// @vitest-environment jsdom
import React, { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleLocation } from "../types/module-ui.js";
import type { ModuleUiContext } from "./index.js";
import {
  ModuleLink, ModuleUiProvider, reactEntry, useModuleLocation, useModuleNavigate, useModuleSearchParams, useModuleUi,
} from "./react.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A context that keeps its own location, as the dashboard's does. */
function fakeContext(start = "/accounts?tab=orders") {
  const listeners = new Set<(location: ModuleLocation) => void>();
  let current: ModuleLocation = { path: start.split("?")[0]!, search: start.includes("?") ? `?${start.split("?")[1]}` : "" };
  const navigate = vi.fn((to: string) => {
    const [path, query] = to.split("?");
    current = { path: path!, search: query ? `?${query}` : "" };
    listeners.forEach(listener => listener(current));
  });
  const context = {
    moduleId: "io.acme.crm",
    version: "1.0.0",
    location: () => current,
    navigate,
    href: (to: string) => `/m/io.acme.crm${to}`,
    onLocationChange: (listener: (location: ModuleLocation) => void) => { listeners.add(listener); return () => listeners.delete(listener); },
  } as unknown as ModuleUiContext;
  return { context, navigate, listeners };
}

// This package's own React and react-dom, so the tree and the renderer share one React (see test-support/render-hook.ts).
const roots: Root[] = [];
function mount(element: ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));
  return { container, root };
}
const click = (element: Element, init: MouseEventInit = {}) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  act(() => { element.dispatchEvent(event); });
  return event;
};

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

const within = (context: ModuleUiContext, node: ReactElement) => createElement(ModuleUiProvider, { context }, node);

describe("module UI helpers for React", () => {
  it("hands the context to the pages below the provider and refuses to work without one", () => {
    const { context } = fakeContext();
    const Show = () => <span>{useModuleUi().moduleId}</span>;

    expect(mount(within(context, <Show />)).container.textContent).toBe("io.acme.crm");

    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => mount(<Show />)).toThrow(/mount them with reactEntry/);
    quiet.mockRestore();
  });

  it("follows the page as it moves, and when only its query string does", () => {
    const { context, navigate } = fakeContext();
    const Where = () => { const { path, search } = useModuleLocation(); return <span>{path}{search}</span>; };
    const { container } = mount(within(context, <Where />));
    expect(container.textContent).toBe("/accounts?tab=orders");

    act(() => navigate("/accounts?tab=notes"));
    expect(container.textContent).toBe("/accounts?tab=notes");
    act(() => navigate("/tickets"));
    expect(container.textContent).toBe("/tickets");
  });

  it("stops listening when the page goes", () => {
    const { context, listeners } = fakeContext();
    const Where = () => <span>{useModuleLocation().path}</span>;
    const { root } = mount(within(context, <Where />));
    expect(listeners.size).toBe(1);

    act(() => root.unmount());

    expect(listeners.size).toBe(0);
  });

  it("navigates through the context", () => {
    const { context, navigate } = fakeContext();
    const Go = () => { const go = useModuleNavigate(); return <button onClick={() => go("/tickets", { replace: true })}>go</button>; };
    const { container } = mount(within(context, <Go />));

    click(container.querySelector("button")!);

    expect(navigate).toHaveBeenCalledWith("/tickets", { replace: true });
  });

  it("changes the query string and keeps the page, replacing the entry of the history", () => {
    const { context, navigate } = fakeContext("/accounts?tab=orders&q=ada");
    let change!: ReturnType<typeof useModuleSearchParams>[1];
    const Search = () => { const [params, set] = useModuleSearchParams(); change = set; return <span>{params.get("tab") ?? "none"}</span>; };
    const { container } = mount(within(context, <Search />));
    expect(container.textContent).toBe("orders");

    act(() => change({ tab: "notes", q: undefined }));

    expect(navigate).toHaveBeenCalledWith("/accounts?tab=notes", { replace: true });
    expect(container.textContent).toBe("notes");
    act(() => change({ tab: "" }, { replace: false }));
    expect(navigate).toHaveBeenLastCalledWith("/accounts", { replace: false });
  });

  describe("ModuleLink", () => {
    it("is a link to the page, so it can open in a new tab", () => {
      const { context } = fakeContext();
      const { container } = mount(within(context, <ModuleLink to="/tickets">Tickets</ModuleLink>));

      expect(container.querySelector("a")!.getAttribute("href")).toBe("/m/io.acme.crm/tickets");
    });

    it("goes there without a reload when it is simply clicked", () => {
      const { context, navigate } = fakeContext();
      const { container } = mount(within(context, <ModuleLink to="/tickets" replace>Tickets</ModuleLink>));

      const event = click(container.querySelector("a")!);

      expect(event.defaultPrevented).toBe(true);
      expect(navigate).toHaveBeenCalledWith("/tickets", { replace: true });
    });

    it.each([
      ["a modifier key", { ctrlKey: true }],
      ["a command key", { metaKey: true }],
      ["shift", { shiftKey: true }],
      ["alt", { altKey: true }],
      ["a middle click", { button: 1 }],
    ])("leaves %s to the browser", (_name, init) => {
      const { context, navigate } = fakeContext();
      const { container } = mount(within(context, <ModuleLink to="/tickets">Tickets</ModuleLink>));

      const event = click(container.querySelector("a")!, init);

      expect(event.defaultPrevented).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    });

    it("lets a click handler of the page stop it, and leaves a link that opens elsewhere alone", () => {
      const { context, navigate } = fakeContext();
      const { container } = mount(within(context, (
        <>
          <ModuleLink to="/a" onClick={event => event.preventDefault()}>A</ModuleLink>
          <ModuleLink to="/b" target="_blank">B</ModuleLink>
        </>
      )));

      for (const link of container.querySelectorAll("a")) click(link);

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe("reactEntry", () => {
    it("draws the app in the container with the context, and takes it away on cleanup", () => {
      const { context } = fakeContext();
      const container = document.createElement("div");
      document.body.append(container);
      const App = () => <p>{useModuleUi().moduleId}</p>;

      let cleanupEntry!: () => void;
      act(() => { cleanupEntry = reactEntry(App).mount!(container, context) as () => void; });
      expect(container.textContent).toBe("io.acme.crm");

      act(() => cleanupEntry());
      expect(container.textContent).toBe("");
    });

    it("is also a component for the dashboard to draw inside its own tree, which gives it the context", () => {
      const { context } = fakeContext();
      const Entry = reactEntry(() => <p>{useModuleUi().moduleId}</p>).component!;

      const { container } = mount(<Entry context={context} />);

      expect(container.textContent).toBe("io.acme.crm");
    });

    it("lets the module wrap the tree, with the context at hand", () => {
      const { context } = fakeContext();
      const container = document.createElement("div");
      document.body.append(container);
      const wrap = vi.fn((tree: ReactElement, given: ModuleUiContext) => <section data-version={given.version}>{tree}</section>);

      act(() => { reactEntry(() => <i>page</i>, { wrap }).mount!(container, context); });

      expect(wrap).toHaveBeenCalledOnce();
      expect(container.querySelector("section")!.getAttribute("data-version")).toBe("1.0.0");
      expect(container.querySelector("i")!.textContent).toBe("page");
    });
  });
});
