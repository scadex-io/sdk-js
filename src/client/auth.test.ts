// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthClient, getAccessToken, isAuthenticated } from "./auth.js";

describe("getAccessToken", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("is null when nothing is stored", () => {
    expect(getAccessToken()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });

  it.each(["better-auth.session_token", "auth:token", "authjs.session-token", "session"])("finds a token kept under %s", key => {
    localStorage.setItem(key, "tok-1");
    expect(getAccessToken()).toBe("tok-1");
    expect(isAuthenticated()).toBe(true);
  });

  it("finds a token that only the tab's own storage holds", () => {
    sessionStorage.setItem("better-auth.session_token", "tab-token");
    expect(getAccessToken()).toBe("tab-token");
  });

  it("prefers better-auth's own key to the others, and a stored token to a session one", () => {
    localStorage.setItem("session", "generic");
    localStorage.setItem("auth:token", "colon");
    expect(getAccessToken()).toBe("colon");
    localStorage.setItem("better-auth.session_token", "better-auth");
    expect(getAccessToken()).toBe("better-auth");

    localStorage.clear();
    sessionStorage.setItem("better-auth.session_token", "tab-token");
    localStorage.setItem("session", "stored-generic");
    // Everything kept for good is looked at before anything kept for the tab, whichever key it is under.
    expect(getAccessToken()).toBe("stored-generic");
  });

  it("skips an empty token and carries on to the next place", () => {
    localStorage.setItem("better-auth.session_token", "");
    sessionStorage.setItem("auth:token", "tab-token");
    expect(getAccessToken()).toBe("tab-token");
  });

  it("is null, rather than failing, where there is no window at all", () => {
    localStorage.setItem("session", "tok");
    vi.stubGlobal("window", undefined);

    expect(getAccessToken()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });
});

describe("createAuthClient", () => {
  let urls: string[];

  beforeEach(() => {
    urls = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      urls.push(input instanceof Request ? input.url : String(input));
      return new Response("null", { status: 200, headers: { "content-type": "application/json" } });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ["http://gateway", "http://gateway/api/auth/get-session"],
    ["http://gateway/", "http://gateway/api/auth/get-session"],
    ["https://plant.example:8443", "https://plant.example:8443/api/auth/get-session"],
  ])("talks to the gateway's /api/auth routes from %s", async (baseUrl, expected) => {
    const auth = createAuthClient(baseUrl);

    await auth.getSession();

    expect(urls).toEqual([expected]);
  });

  it("has the getSession that useAuth reads the session with", () => {
    expect(typeof createAuthClient("http://gateway").getSession).toBe("function");
  });
});
