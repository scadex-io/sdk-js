import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

describe("a provider's two trees in the tag list", () => {
  let urls: string[];
  const client = new Client("http://gateway/");

  beforeEach(() => {
    urls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return json([
        { id: "1", path: "[default]Motor", name: "Motor", parentPath: "[default]", kind: "udt-type", enabled: true, tree: "types" },
        { id: "2", path: "[default]Motor", name: "Motor", parentPath: "[default]", kind: "folder", enabled: true, tree: "tags" },
      ]);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists both trees, each row saying which, unless one is asked for", async () => {
    const both = await client.tags.list();
    expect(both.map(t => t.tree)).toEqual(["types", "tags"]);
    expect(urls[0]).toMatch(/\/api\/v1\/tags$/);
    await client.tags.list({ tree: "tags" });
    expect(urls[1]).toMatch(/\/api\/v1\/tags\?tree=tags$/);
    await client.tags.list("srv");
    expect(urls[2]).toContain("serverId=srv");
  });

  it("lists a provider's types top by its key and the types tree", async () => {
    await client.tags.listChildren("[P]", { tree: "types" });
    const url = new URL(urls[0]!);
    expect(url.searchParams.get("parentPath")).toBe("[P]");
    expect(url.searchParams.get("tree")).toBe("types");
    await client.tags.listChildren(null);
    expect(new URL(urls[1]!).searchParams.get("tree")).toBeNull();
  });
});
