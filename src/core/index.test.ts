import { describe, it, expect } from "vitest";
import {
  normalizeParamKey,
  parseInstanceParams,
  resolveRelativePath,
  buildBuiltins,
  substituteParams,
  type SubstituteCtx,
} from "./index";
import { ROLES, hasRole, parseRole } from "./roles";

describe("normalizeParamKey", () => {
  it("strips a single pair of braces", () => {
    expect(normalizeParamKey("{OPCUA}")).toBe("OPCUA");
  });

  it("strips multiple wrapping braces", () => {
    expect(normalizeParamKey("{{DB}}")).toBe("DB");
  });

  it("trims surrounding whitespace inside the braces", () => {
    expect(normalizeParamKey("{ DB }")).toBe("DB");
  });

  it("leaves an unwrapped key unchanged", () => {
    expect(normalizeParamKey("DB")).toBe("DB");
  });

  it("trims a bare key with no braces", () => {
    expect(normalizeParamKey("  DB  ")).toBe("DB");
  });

  it("returns empty string for an empty input", () => {
    expect(normalizeParamKey("")).toBe("");
  });
});

describe("parseInstanceParams", () => {
  it("returns an empty object for null/undefined/empty", () => {
    expect(parseInstanceParams(null)).toEqual({});
    expect(parseInstanceParams(undefined)).toEqual({});
    expect(parseInstanceParams("")).toEqual({});
  });

  it("parses a plain JSON object", () => {
    expect(parseInstanceParams('{"DB":"Motor","OPCUA":"S7"}')).toEqual({
      DB: "Motor",
      OPCUA: "S7",
    });
  });

  it("normalises brace-wrapped keys", () => {
    expect(parseInstanceParams('{"{OPCUA}":"PLC1"}')).toEqual({ OPCUA: "PLC1" });
  });

  it("prefers the non-empty value when both key forms are present", () => {
    // OPCUA set first to a real value; the brace form normalises to the same
    // key with an empty value and must not clobber it.
    expect(parseInstanceParams('{"OPCUA":"PLC1","{OPCUA}":""}')).toEqual({
      OPCUA: "PLC1",
    });
  });

  it("coerces non-string values to strings", () => {
    expect(parseInstanceParams('{"count":5,"flag":true}')).toEqual({
      count: "5",
      flag: "true",
    });
  });

  it("returns an empty object for malformed JSON", () => {
    expect(parseInstanceParams("{not json")).toEqual({});
  });

  it("returns an empty object for non-object JSON (array)", () => {
    expect(parseInstanceParams("[1,2,3]")).toEqual({});
  });
});

describe("resolveRelativePath", () => {
  const root = "Plant1.LineA.Motor1";

  it("returns null for null/undefined", () => {
    expect(resolveRelativePath(null, root)).toBeNull();
    expect(resolveRelativePath(undefined, root)).toBeNull();
  });

  it("leaves an absolute path unchanged", () => {
    expect(resolveRelativePath("Plant1.X.Y", root)).toBe("Plant1.X.Y");
  });

  it("resolves '.' to the instance root", () => {
    expect(resolveRelativePath(".", root)).toBe(root);
  });

  it("resolves './Speed' to a child of the root", () => {
    expect(resolveRelativePath("./Speed", root)).toBe("Plant1.LineA.Motor1.Speed");
  });

  it("resolves '..' to the parent", () => {
    expect(resolveRelativePath("..", root)).toBe("Plant1.LineA");
  });

  it("resolves '../Sibling' to a sibling of the instance", () => {
    expect(resolveRelativePath("../Sibling", root)).toBe("Plant1.LineA.Sibling");
  });

  it("resolves '../..' to the grandparent", () => {
    expect(resolveRelativePath("../..", root)).toBe("Plant1");
  });

  it("refuses to ascend past the root", () => {
    // 'A' has one segment: the first '..' empties the base, the second cannot
    // ascend further, so the original relative ref is returned untouched.
    expect(resolveRelativePath("../..", "A")).toBe("../..");
  });
});

describe("buildBuiltins", () => {
  it("derives every builtin for a nested member", () => {
    expect(buildBuiltins("devices.motors.M003", "State.doc", "doc")).toEqual({
      InstanceName: "M003",
      InstancePath: "devices.motors.M003",
      InstanceParent: "devices.motors",
      TagName: "doc",
      TagPath: "State.doc",
      RootMember: "doc",
    });
  });

  it("leaves TagName/TagPath empty when no memberKey is given", () => {
    const b = buildBuiltins("devices.motors.M003");
    expect(b.TagName).toBe("");
    expect(b.TagPath).toBe("");
  });

  it("defaults RootMember to empty string when null/undefined", () => {
    expect(buildBuiltins("a.b", "m").RootMember).toBe("");
    expect(buildBuiltins("a.b", "m", null).RootMember).toBe("");
  });

  it("yields an empty InstanceParent for a single-segment instance path", () => {
    const b = buildBuiltins("M003", "Speed");
    expect(b.InstanceName).toBe("M003");
    expect(b.InstanceParent).toBe("");
  });

  it("uses the leaf segment of a deep memberKey for TagName", () => {
    expect(buildBuiltins("inst", "A.B.C").TagName).toBe("C");
  });
});

describe("substituteParams", () => {
  const ctx = (over: Partial<SubstituteCtx> = {}): SubstituteCtx => ({
    params: {},
    paramDefaults: {},
    builtins: {},
    ...over,
  });

  it("returns null for null/undefined input", () => {
    expect(substituteParams(null, ctx())).toBeNull();
    expect(substituteParams(undefined, ctx())).toBeNull();
  });

  it("returns a string with no placeholders unchanged", () => {
    expect(substituteParams("ns=3;s=Motor", ctx())).toBe("ns=3;s=Motor");
  });

  it("substitutes from params", () => {
    expect(substituteParams("{OPCUA}", ctx({ params: { OPCUA: "PLC1" } }))).toBe("PLC1");
  });

  it("substitutes from builtins", () => {
    expect(
      substituteParams("{InstanceName}", ctx({ builtins: { InstanceName: "M003" } })),
    ).toBe("M003");
  });

  it("falls back to paramDefaults", () => {
    expect(substituteParams("{DB}", ctx({ paramDefaults: { DB: "Motor" } }))).toBe("Motor");
  });

  it("honours lookup order params > builtins > paramDefaults", () => {
    const c = ctx({
      params: { X: "fromParams" },
      builtins: { X: "fromBuiltins" },
      paramDefaults: { X: "fromDefaults" },
    });
    expect(substituteParams("{X}", c)).toBe("fromParams");

    const c2 = ctx({ builtins: { X: "fromBuiltins" }, paramDefaults: { X: "fromDefaults" } });
    expect(substituteParams("{X}", c2)).toBe("fromBuiltins");
  });

  it("leaves an unresolved placeholder intact", () => {
    expect(substituteParams("{Missing}", ctx())).toBe("{Missing}");
  });

  it("resolves multiple placeholders in one template", () => {
    const c = ctx({ params: { DB: "Motor", ID: "M003" } });
    expect(substituteParams('ns=3;s="{DB}"."{ID}"."LC"', c)).toBe('ns=3;s="Motor"."M003"."LC"');
  });

  it("applies a single modifier", () => {
    expect(substituteParams("{Name|upper}", ctx({ params: { Name: "motor" } }))).toBe("MOTOR");
  });

  it("chains multiple modifiers left to right", () => {
    expect(substituteParams("{Name|trim|upper}", ctx({ params: { Name: "  motor  " } }))).toBe(
      "MOTOR",
    );
  });

  it("supports case-conversion modifiers", () => {
    const c = ctx({ params: { Name: "pump station two" } });
    expect(substituteParams("{Name|snake}", c)).toBe("pump_station_two");
    expect(substituteParams("{Name|kebab}", c)).toBe("pump-station-two");
    expect(substituteParams("{Name|pascal}", c)).toBe("PumpStationTwo");
    expect(substituteParams("{Name|camel}", c)).toBe("pumpStationTwo");
  });

  it("leaves the whole placeholder intact for an unknown modifier", () => {
    expect(substituteParams("{Name|bogus}", ctx({ params: { Name: "x" } }))).toBe("{Name|bogus}");
  });

  it("resolves a buildBuiltins context end-to-end (mirrors gateway/dashboard usage)", () => {
    const c: SubstituteCtx = {
      params: { DB: "Motor" },
      paramDefaults: {},
      builtins: buildBuiltins("devices.motors.M003", "State.doc", "doc"),
    };
    expect(substituteParams('ns=3;s="{DB}"."{InstanceName}"."LC"', c)).toBe(
      'ns=3;s="Motor"."M003"."LC"',
    );
  });
});

describe("roles", () => {
  it("gives each role everything below it and nothing above", () => {
    expect(hasRole("admin", "viewer")).toBe(true);
    expect(hasRole("engineer", "operator")).toBe(true);
    expect(hasRole("operator", "operator")).toBe(true);
    expect(hasRole("operator", "engineer")).toBe(false);
    expect(hasRole("viewer", "operator")).toBe(false);
    expect(ROLES).toEqual(["viewer", "operator", "engineer", "admin"]);
  });

  it("treats anything unknown as the lowest role", () => {
    expect(parseRole("engineer")).toBe("engineer");
    expect(parseRole("root")).toBe("viewer");
    expect(parseRole(undefined)).toBe("viewer");
  });
});

describe("parseInstanceParams with an already-parsed object", () => {
  it("accepts the object form some gateway responses use", () => {
    expect(parseInstanceParams({ MotorNo: "102", Server: "" })).toEqual({
      MotorNo: "102",
      Server: "",
    });
    expect(parseInstanceParams({ "{OPCUA}": "PLC1" })).toEqual({ OPCUA: "PLC1" });
  });
});
