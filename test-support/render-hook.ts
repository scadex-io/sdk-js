/**
 * Renders a hook for a test, with this package's own React and react-dom, so the hook and the renderer share one React.
 *
 * `@testing-library/react` would do the same job, but inside the platform workspace it resolves a react-dom of its own, which
 * leaves the hooks under test with a second React and "Invalid hook call". It lives outside `src/`, so it is neither built nor published.
 * Tests that use it need a DOM: `// @vitest-environment jsdom` on their first line.
 */
import { Component, act, createElement, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

export { act };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Holds what a component below it threw, so the test can be given it the way a failing call would give it. */
class Catch extends Component<{ children: ReactNode; onError: (error: unknown) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown, _info: ErrorInfo) { this.props.onError(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

const mounted = new Set<() => void>();

/** Takes down everything `renderHook` put up. Call it in `afterEach`. */
export function cleanup(): void {
  for (const unmount of [...mounted]) unmount();
}

export function renderHook<Result, Props = undefined>(
  hook: (props: Props) => Result,
  options: { wrapper?: ComponentType<{ children: ReactNode }>; initialProps?: Props } = {},
) {
  const result = { current: undefined as Result };
  let thrown: { error: unknown } | null = null;
  let props = options.initialProps as Props;

  function Probe({ value }: { value: Props }) {
    result.current = hook(value);
    return null;
  }
  const tree = () => {
    const probe = createElement(Probe, { value: props });
    const guarded = createElement(Catch, { onError: (error: unknown) => { thrown = { error }; } }, probe);
    return options.wrapper ? createElement(options.wrapper, null, guarded) : guarded;
  };
  const show = () => {
    thrown = null;
    act(() => root.render(tree()));
    // A hook that throws while rendering fails the test the way it would fail the call.
    if (thrown) throw (thrown as { error: unknown }).error;
  };

  const root = createRoot(document.createElement("div"));
  let open = true;
  const unmount = () => {
    if (!open) return;
    open = false;
    mounted.delete(unmount);
    act(() => root.unmount());
  };
  mounted.add(unmount);
  try {
    show();
  } catch (error) {
    unmount();
    throw error;
  }

  return {
    result,
    /** Renders again, with new props when they are given. */
    rerender: (...next: [] | [Props]) => {
      if (next.length > 0) props = next[0] as Props;
      show();
    },
    unmount,
  };
}
