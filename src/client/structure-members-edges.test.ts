import { describe, expect, it } from "vitest";
import { documentSource, nodeIdTemplate, parameterizedVariableMembers, structureMembers } from "./structure-members.js";

describe("structureMembers at its limits", () => {
  it("keeps 200 fields and says which it left out beyond that", () => {
    const value = Object.fromEntries(Array.from({ length: 205 }, (_unused, index) => [`f${index}`, index]));

    const result = structureMembers(value)!;

    // The document, and a derived member for each of the first 200 fields.
    expect(result.members).toHaveLength(201);
    expect(result.skipped).toHaveLength(5);
    expect(result.skipped[0]).toBe("f200: the type is limited to 200 fields");
  });

  it("opens a structure inside a structure only so far, and keeps what is deeper as one field", () => {
    const result = structureMembers({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } })!;

    expect(result.members.map(member => member.memberPath)).toEqual(["doc", "a.b.c.d.e.f"]);
    expect(result.members[1]!.property).toBe("{TagPath}");
  });

  it("takes an empty structure inside one for a field of its own", () => {
    const result = structureMembers({ a: {}, b: { c: 1 } })!;

    expect(result.members.map(member => member.memberPath)).toEqual(["doc", "a", "b.c"]);
  });

  it("does not let two fields take one member name", () => {
    const result = structureMembers({ "my field": 1, my_field: 2, "My Field": 3 })!;

    const names = result.members.map(member => member.memberPath.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it("tells a nested field from a field that has a dot in its name", () => {
    const result = structureMembers({ a: { "b.c": 1, d: 2 } })!;

    expect(result.members.map(member => member.memberPath)).toEqual(["doc", "a.d"]);
    expect(result.skipped).toEqual(["a.b.c: the name has a dot or bracket"]);
  });
});

describe("nodeIdTemplate", () => {
  it.each([
    ['ns=3;s="Motors"."M001"', 'ns=3;s="Motors"."{ID}"'],
    ['ns=3;s="Motors"."M001"."Freq"', 'ns=3;s="Motors"."M001"."{ID}"'],
    ['ns=3;s="M001"', 'ns=3;s="{ID}"'],
    ['ns=3;s="A.B"', 'ns=3;s="{ID}"'],
    ["ns=2;i=5", "{ID}"],
    ["ns=3;s=Plain.Name", "{ID}"],
    ["", "{ID}"],
  ])("makes %s into %s", (nodeId, template) => {
    expect(nodeIdTemplate(nodeId)).toBe(template);
  });
});

describe("documentSource", () => {
  it.each([
    ["Speed", "./{RootMember}"],
    ["Motor.Speed", "../{RootMember}"],
    ["Motor.Drive.Speed", "../../{RootMember}"],
  ])("finds the document from %s as %s", (memberPath, source) => {
    expect(documentSource(memberPath)).toBe(source);
  });
});

describe("parameterizedVariableMembers", () => {
  const NODE = 'ns=3;s="Motors"."M001"';

  it("makes a folder of a variable that has variables beneath it, and a tag of each other one", () => {
    const members = parameterizedVariableMembers([
      { relativePath: "Freq", nodeId: `${NODE}."Freq"` },
      { relativePath: "Freq.Act", nodeId: `${NODE}."Freq"."Act"` },
      { relativePath: "Freq.Set", nodeId: `${NODE}."Freq"."Set"` },
    ], NODE);

    expect(members.map(member => [member.memberPath, member.kind])).toEqual([["Freq", "folder"], ["Freq.Act", "opcua"], ["Freq.Set", "opcua"]]);
    expect(members[1]!.nodeId).toBe('ns=3;s="Motors"."{ID}"."Freq"."Act"');
  });

  it("keeps the node id of a variable that is not under the scanned node, and binds the rest to the instance's server", () => {
    const members = parameterizedVariableMembers([{ relativePath: "Remote", nodeId: 'ns=9;s="Other"."Remote"' }], NODE);

    expect(members).toEqual([{ memberPath: "Remote", kind: "opcua", nodeId: 'ns=9;s="Other"."Remote"', serverRef: "{OPCUA}" }]);
  });

  it("puts a member that reads the scanned node itself first, when asked", () => {
    const members = parameterizedVariableMembers([{ relativePath: "Freq", nodeId: `${NODE}."Freq"` }], NODE, "doc");

    expect(members[0]).toEqual({ memberPath: "doc", kind: "opcua", nodeId: 'ns=3;s="Motors"."{ID}"', serverRef: "{OPCUA}" });
    expect(members).toHaveLength(2);
  });

  it("makes no members for no variables", () => {
    expect(parameterizedVariableMembers([], NODE)).toEqual([]);
  });
});
