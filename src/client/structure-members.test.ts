import { describe, expect, it } from "vitest";
import { STRUCTURE_BINDING, documentSource, parameterizedVariableMembers, structureMembers, structureParameters } from "./structure-members.js";

const binding = STRUCTURE_BINDING;

describe("structureMembers", () => {
  it("binds one member to the variable and derives a member for each field", () => {
    const result = structureMembers({ Name: "Pump", Speed: 42 }, binding)!;
    expect(result.members[0]).toEqual({ memberPath: "doc", kind: "opcua", nodeId: "{ID}", serverRef: "{OPCUA}" });
    expect(result.members.slice(1)).toEqual([
      { memberPath: "Name", kind: "derived", sourceTag: "./{RootMember}", property: "{TagPath}" },
      { memberPath: "Speed", kind: "derived", sourceTag: "./{RootMember}", property: "{TagPath}" },
    ]);
  });

  it("turns a structure inside a structure into a folder", () => {
    const result = structureMembers({ Motor: { Speed: 1, Temp: 2 }, On: true }, binding)!;
    const paths = result.members.map(member => member.memberPath);
    expect(paths).toEqual(["doc", "Motor.Speed", "Motor.Temp", "On"]);
    expect(result.members.find(member => member.memberPath === "Motor.Temp")!.property).toBe("{TagPath}");
  });

  it("keeps an array as one field", () => {
    const result = structureMembers({ Readings: [1, 2, 3] }, binding)!;
    expect(result.members.map(member => member.memberPath)).toEqual(["doc", "Readings"]);
  });

  it("does not clash with a field called doc", () => {
    const result = structureMembers({ doc: "x" }, binding)!;
    expect(result.members.map(member => member.memberPath)).toEqual(["doc_", "doc"]);
    expect(result.documentPath).toBe("doc_");
  });

  it("writes the field path out when the member name had to change", () => {
    const result = structureMembers({ "my field": 1 }, binding)!;
    expect(result.members[1]).toMatchObject({ memberPath: "my_field", property: "my field" });
  });

  it("leaves out a field whose name the property path would misread", () => {
    const result = structureMembers({ "a.b": 1, ok: 2 }, binding)!;
    expect(result.members.map(member => member.memberPath)).toEqual(["doc", "ok"]);
    expect(result.skipped).toHaveLength(1);
  });

  it("gives nothing for a value that isn't a structure", () => {
    expect(structureMembers(5, binding)).toBeNull();
    expect(structureMembers([1], binding)).toBeNull();
    expect(structureMembers({}, binding)).toBeNull();
    expect(structureMembers("{...}", binding)).toBeNull();
  });

  it("names the document as the root member", () => {
    expect(structureMembers({ a: 1 })!.documentPath).toBe("doc");
  });

  it("is not tied to one node: the node and server come from parameters", () => {
    const document = structureMembers({ a: 1 })!.members[0]!;
    expect(document.nodeId).toBe("{ID}");
    expect(document.serverRef).toBe("{OPCUA}");
    expect(structureParameters("srv1")).toEqual([
      { name: "OPCUA", dataType: "OPC-UA Server", defaultValue: "srv1" },
      { name: "ID", dataType: "String", defaultValue: "{InstanceName}" },
    ]);
  });
});

describe("parameterizedVariableMembers", () => {
  const scanned = 'ns=3;s="Motor"."M001"';

  it("replaces only the scanned node's name with {ID} and the server with {OPCUA}", () => {
    const members = parameterizedVariableMembers([
      { relativePath: "Freq", nodeId: `${scanned}."Freq"` },
      { relativePath: "Freq.iErrId", nodeId: `${scanned}."Freq"."iErrId"` },
    ], scanned);
    expect(members).toEqual([
      { memberPath: "Freq", kind: "folder" },
      { memberPath: "Freq.iErrId", kind: "opcua", nodeId: 'ns=3;s="Motor"."{ID}"."Freq"."iErrId"', serverRef: "{OPCUA}" },
    ]);
  });

  it("can lead with a document member that reads the scanned node", () => {
    const members = parameterizedVariableMembers([{ relativePath: "Freq", nodeId: `${scanned}."Freq"` }], scanned, "doc");
    expect(members[0]).toEqual({ memberPath: "doc", kind: "opcua", nodeId: 'ns=3;s="Motor"."{ID}"', serverRef: "{OPCUA}" });
    expect(members).toHaveLength(2);
  });

  it("leaves a variable alone when it isn't beneath the scanned node", () => {
    const [member] = parameterizedVariableMembers([{ relativePath: "Other", nodeId: 'ns=3;s="Elsewhere"' }], scanned);
    expect(member!.nodeId).toBe('ns=3;s="Elsewhere"');
  });
});

describe("documentSource", () => {
  it("is beside the member at the top and one folder up for each level down", () => {
    expect(documentSource("On")).toBe("./{RootMember}");
    expect(documentSource("Motor.Speed")).toBe("../{RootMember}");
    expect(documentSource("A.B.C")).toBe("../../{RootMember}");
  });
});
