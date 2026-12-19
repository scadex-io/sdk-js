import { describe, expect, it } from "vitest";
import { parseInstanceParams, substituteParams, type SubstituteCtx } from "./index.js";

const ctx = (params: Record<string, string> = {}, builtins: Record<string, string> = {}): SubstituteCtx => ({ params, builtins, paramDefaults: {} });

describe("parseInstanceParams with values that are not text", () => {
  it("reads null and undefined as empty, and numbers and booleans as their text", () => {
    expect(parseInstanceParams('{"A":null,"B":5,"C":true,"D":1.5}')).toEqual({ A: "", B: "5", C: "true", D: "1.5" });
    expect(parseInstanceParams({ A: null, B: undefined, C: 0 })).toEqual({ A: "", B: "", C: "0" });
  });

  it.each(["null", "5", '"text"', "true", "[]", "not json", ""])("reads %j as no parameters", raw => {
    expect(parseInstanceParams(raw)).toEqual({});
  });
});

describe("substituteParams", () => {
  it("fills every placeholder in a template, however many there are side by side", () => {
    expect(substituteParams("{A}{A}-{B}", ctx({ A: "x", B: "y" }))).toBe("xx-y");
  });

  it("does a single pass: a value that looks like a placeholder stays as it is, and so does a dollar sign in one", () => {
    expect(substituteParams("{A}", ctx({ A: "{B}", B: "no" }))).toBe("{B}");
    expect(substituteParams("{A}", ctx({ A: "$& $1 $$" }))).toBe("$& $1 $$");
  });

  it.each(["{}", "{1abc}", "{a-b}", "{a b}", "{ A }", "{A", "A}", "{{A", "{A|}", "{|upper}"])("does not take %j for a placeholder", template => {
    expect(substituteParams(template, ctx({ A: "x" }))).toBe(template);
  });

  it("reads a name of letters, digits and underscores that does not start with a digit", () => {
    expect(substituteParams("{_a}{B2}{c_d}", ctx({ _a: "1", B2: "2", c_d: "3" }))).toBe("123");
  });

  it("knows a modifier in any case, and leaves an empty value empty", () => {
    expect(substituteParams("{A|UPPER}|{A|Trim}", ctx({ A: " x " }))).toBe(" X |x");
    expect(substituteParams("{A|snake|upper}", ctx({ A: "" }))).toBe("");
  });

  it.each([
    ["upper", "pump Station-2", "PUMP STATION-2"],
    ["lower", "Pump STATION", "pump station"],
    ["capitalize", "pUMP sTATION", "Pump station"],
    ["title", "pump station-two", "Pump Station-Two"],
    ["snake", "PumpStation 2-two_x", "pump_station_2_two_x"],
    ["kebab", "pumpStation Two", "pump-station-two"],
    ["pascal", "pump_station two", "PumpStationTwo"],
    ["camel", "Pump Station Two", "pumpStationTwo"],
    ["snake", "Tank2Level", "tank2_level"],
    ["trim", "  x  ", "x"],
  ])("applies %s to %j as %j", (modifier, input, expected) => {
    expect(substituteParams(`{V|${modifier}}`, ctx({ V: input }))).toBe(expected);
  });

  it("leaves the whole placeholder when any modifier in the chain is unknown, even after a good one", () => {
    expect(substituteParams("{V|upper|nope}", ctx({ V: "x" }))).toBe("{V|upper|nope}");
  });

  it("gives null for nothing, and the same text for text with nothing to fill", () => {
    expect(substituteParams(null, ctx())).toBeNull();
    expect(substituteParams(undefined, ctx())).toBeNull();
    expect(substituteParams("", ctx())).toBe("");
    expect(substituteParams("no placeholders", ctx())).toBe("no placeholders");
  });
});
