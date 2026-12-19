import { describe, expect, it } from "vitest";
import { COLOR_TOKENS, colorCss, colorToValue, isShowAsKeyword, matchColorRule, parseShowAs, ruleHolds, stringifyShowAs, valueAsColor, type ColorRule, type ShowAs } from "./show-as.js";
import { formatScalarValue } from "./tag-value.js";

describe("parseShowAs / stringifyShowAs", () => {
  it("reads the keywords and keeps a numeral pattern as a number", () => {
    expect(parseShowAs("")).toEqual({ kind: "number", pattern: "" });
    expect(parseShowAs("0.00")).toEqual({ kind: "number", pattern: "0.00" });
    expect(parseShowAs(" bits ")).toEqual({ kind: "bits" });
    expect(parseShowAs("color")).toEqual({ kind: "color" });
  });

  it("round-trips colour by value", () => {
    const showAs: ShowAs = {
      kind: "colorMap",
      rules: [
        { op: "=", value: "1", color: "running", label: "Running" },
        { op: ">=", value: "95", color: "alarm" },
        { op: "else", color: "#888888" },
      ],
      pattern: "0.0",
      labelOnly: true,
    };
    const text = stringifyShowAs(showAs);
    expect(text.startsWith("colors:")).toBe(true);
    expect(parseShowAs(text)).toEqual(showAs);
  });

  it("survives a broken colour setting", () => {
    expect(parseShowAs("colors:{nope")).toEqual({ kind: "colorMap", rules: [] });
  });
});

describe("matchColorRule", () => {
  const rules = parseShowAs(stringifyShowAs({
    kind: "colorMap",
    rules: [
      { op: ">=", value: "95", color: "alarm", label: "Too high" },
      { op: ">=", value: "80", color: "warning", label: "High" },
      { op: "else", color: "running" },
    ],
  }));
  const list = rules.kind === "colorMap" ? rules.rules : [];

  it("takes the first rule that holds, in order", () => {
    expect(matchColorRule(list, 97)?.label).toBe("Too high");
    expect(matchColorRule(list, 87.3)?.label).toBe("High");
    expect(matchColorRule(list, 20)?.color).toBe("running");
  });

  it("compares booleans as words or 1/0, and text as text", () => {
    expect(matchColorRule([{ op: "=", value: "true", color: "running" }], true)?.color).toBe("running");
    expect(matchColorRule([{ op: "=", value: "1", color: "running" }], true)?.color).toBe("running");
    expect(matchColorRule([{ op: "=", value: "0", color: "running" }], true)).toBeNull();
    expect(matchColorRule([{ op: "=", value: "Auto", color: "info" }], "auto")?.color).toBe("info");
    expect(matchColorRule([{ op: "!=", value: "3", color: "info" }], 3)).toBeNull();
  });

  it("never matches a missing value except with else", () => {
    expect(matchColorRule([{ op: "=", value: "", color: "info" }], undefined)).toBeNull();
    expect(matchColorRule([{ op: "else", color: "info" }], undefined)?.color).toBe("info");
  });
});

describe("valueAsColor", () => {
  it("reads hex, rgb() and whole numbers", () => {
    expect(valueAsColor("#F80")).toBe("#ff8800");
    expect(valueAsColor("ff8800")).toBe("#ff8800");
    expect(valueAsColor("#1e1e1e80")).toBe("#1e1e1e80");
    expect(valueAsColor("rgb(255, 136, 0)")).toBe("#ff8800");
    expect(valueAsColor("rgba(255,136,0,0.5)")).toBe("#ff880080");
    expect(valueAsColor(16746496)).toBe("#ff8800");
    expect(valueAsColor("16746496")).toBe("#ff8800");
  });

  it("refuses what isn't a colour", () => {
    expect(valueAsColor("red alert")).toBeNull();
    expect(valueAsColor(1.5)).toBeNull();
    expect(valueAsColor(-1)).toBeNull();
    expect(valueAsColor(true)).toBeNull();
  });
});

describe("colorCss", () => {
  it("maps theme names to variables and keeps hex", () => {
    expect(colorCss("alarm")).toBe("var(--status-alarm)");
    expect(colorCss("signal")).toBe("var(--signal)");
    expect(colorCss("#123456")).toBe("#123456");
  });
});

describe("formatScalarValue with Show as", () => {
  it("shows a colour as its code", () => {
    expect(formatScalarValue(16746496, { formatString: "color" })).toBe("#FF8800");
    expect(formatScalarValue("not a colour", { formatString: "color" })).toBe("not a colour");
  });

  it("formats a colour by value with its own pattern, or says only the word", () => {
    const withFormat = stringifyShowAs({ kind: "colorMap", rules: [{ op: "=", value: "2", color: "info", label: "Auto" }], pattern: "0.0" });
    expect(formatScalarValue(2, { formatString: withFormat, unit: "x" })).toBe("2.0 x");
    const wordOnly = stringifyShowAs({ kind: "colorMap", rules: [{ op: "=", value: "2", color: "info", label: "Auto" }], labelOnly: true });
    expect(formatScalarValue(2, { formatString: wordOnly })).toBe("Auto");
    expect(formatScalarValue(3, { formatString: wordOnly })).toBe("3.00");
    const bool = stringifyShowAs({ kind: "colorMap", rules: [{ op: "=", value: "true", color: "running", label: "Running" }], labelOnly: true });
    expect(formatScalarValue(true, { formatString: bool })).toBe("Running");
    expect(formatScalarValue(false, { formatString: bool })).toBe("FALSE");
  });

  it("leaves bits and patterns as they were", () => {
    expect(formatScalarValue(5, { formatString: "bits" })).toBe("5");
    expect(formatScalarValue(5, { formatString: "0.0" })).toBe("5.0");
  });
});

describe("colorToValue", () => {
  it("writes back in the form the tag keeps", () => {
    expect(colorToValue("#99ccff", 10079487)).toBe(0x99ccff);
    expect(colorToValue("#99ccff", "#000000")).toBe("#99CCFF");
    expect(colorToValue("#99ccff", undefined)).toBe("#99CCFF");
    expect(colorToValue("#99ccff", "number")).toBe(0x99ccff);
  });
});

describe("parseShowAs with a setting that was edited by hand", () => {
  it("reads nothing, or only spaces around a pattern, as a number", () => {
    expect(parseShowAs(null)).toEqual({ kind: "number", pattern: "" });
    expect(parseShowAs(undefined)).toEqual({ kind: "number", pattern: "" });
    expect(parseShowAs("  0.0 ")).toEqual({ kind: "number", pattern: "0.0" });
  });

  it("keeps the rules that can be read, and repairs or drops the rest", () => {
    const text = "colors:" + JSON.stringify({
      rules: [
        null,
        5,
        { op: "~", value: 3, color: "alarm" },
        { op: ">", color: "" },
        { color: "info", label: "" },
        { op: "=", value: null, color: "warning", label: "Wait" },
      ],
      format: "  ",
      labelOnly: "yes",
    });

    expect(parseShowAs(text)).toEqual({
      kind: "colorMap",
      rules: [
        { op: "=", value: "3", color: "alarm" },
        { op: "=", color: "info" },
        { op: "=", color: "warning", label: "Wait" },
      ],
    });
  });

  it.each([
    ["rules that are not a list", 'colors:{"rules":"x"}'],
    ["a list in place of the object", "colors:[]"],
    ["null", "colors:null"],
    ["nothing after the keyword", "colors:"],
  ])("reads %s as a colour setting without rules", (_label, text) => {
    expect(parseShowAs(text)).toMatchObject({ kind: "colorMap", rules: [] });
  });
});

describe("stringifyShowAs", () => {
  const bodyOf = (showAs: ShowAs) => JSON.parse(stringifyShowAs(showAs).slice("colors:".length)) as Record<string, unknown>;

  it("writes the keywords and a pattern as they are", () => {
    expect(stringifyShowAs({ kind: "bits" })).toBe("bits");
    expect(stringifyShowAs({ kind: "color" })).toBe("color");
    expect(stringifyShowAs({ kind: "number", pattern: "0.0" })).toBe("0.0");
    expect(stringifyShowAs({ kind: "number", pattern: "" })).toBe("");
  });

  it("leaves the value off an else rule, and writes an empty one for a rule that has none", () => {
    expect(bodyOf({ kind: "colorMap", rules: [{ op: "else", value: "ignored", color: "info" }, { op: ">", color: "alarm" }] })).toEqual({
      rules: [{ op: "else", color: "info" }, { op: ">", value: "", color: "alarm" }],
    });
  });

  it("writes the pattern and the label-only flag only when they are set", () => {
    expect(bodyOf({ kind: "colorMap", rules: [], pattern: "   " })).toEqual({ rules: [] });
    expect(bodyOf({ kind: "colorMap", rules: [], pattern: " 0.0 ", labelOnly: true })).toEqual({ rules: [], format: "0.0", labelOnly: true });
    expect(bodyOf({ kind: "colorMap", rules: [], labelOnly: false })).toEqual({ rules: [] });
  });
});

describe("isShowAsKeyword", () => {
  it.each([
    ["bits", true],
    [" color ", true],
    ['colors:{"rules":[]}', true],
    ["colors:{broken", true],
    ["", false],
    ["0.0", false],
    ["0,0.00", false],
    [null, false],
    [undefined, false],
  ])("%j is %s", (formatString, expected) => {
    expect(isShowAsKeyword(formatString)).toBe(expected);
  });
});

describe("ruleHolds", () => {
  const rule = (op: ColorRule["op"], value?: string): ColorRule => ({ op, value, color: "info" });

  it.each([
    ["=", 5, "5", true],
    ["=", 5, "5.0", true],
    ["=", 5, "6", false],
    ["!=", 5, "6", true],
    [">", 5, "4", true],
    [">", 5, "5", false],
    [">=", 5, "5", true],
    ["<", 5, "6", true],
    ["<", 5, "5", false],
    ["<=", 5, "5", true],
    ["<=", 6, "5", false],
  ] as const)("a number %s: the value %j against %j", (op, value, want, expected) => {
    expect(ruleHolds(rule(op, want), value)).toBe(expected);
  });

  it("compares two numbers as numbers even when they are written as text", () => {
    // As words "10" would come before "9"; the rule must still say 10 is the bigger.
    expect(ruleHolds(rule(">", "9"), "10")).toBe(true);
    expect(ruleHolds(rule("<", "9"), "10")).toBe(false);
    expect(ruleHolds(rule("=", "5"), 5n)).toBe(true);
  });

  it("compares as words, ignoring case and spaces, when either side is not a number", () => {
    expect(ruleHolds(rule("=", " AUTO "), "auto")).toBe(true);
    expect(ruleHolds(rule("!=", "auto"), "Manual")).toBe(true);
    expect(ruleHolds(rule(">", "b"), "C")).toBe(true);
    expect(ruleHolds(rule("<", "b"), "a")).toBe(true);
    // A word against a number: compared as words.
    expect(ruleHolds(rule(">", "5"), "abc")).toBe(true);
    // A rule with no value is an empty word, so only an empty value is equal to it.
    expect(ruleHolds(rule("="), "")).toBe(true);
    expect(ruleHolds(rule("="), "x")).toBe(false);
  });

  it("reads a boolean against the words a person writes for it", () => {
    for (const word of ["true", "1", "on", "yes", " ON "]) {
      expect(ruleHolds(rule("=", word), true)).toBe(true);
      expect(ruleHolds(rule("=", word), false)).toBe(false);
      expect(ruleHolds(rule("!=", word), false)).toBe(true);
    }
    for (const word of ["false", "0", "off", "no"]) {
      expect(ruleHolds(rule("=", word), false)).toBe(true);
      expect(ruleHolds(rule("=", word), true)).toBe(false);
    }
  });

  it("falls back to 1 and 0, or to words, for a boolean that the rule does not name", () => {
    expect(ruleHolds(rule(">", "0"), true)).toBe(true);
    expect(ruleHolds(rule(">", "0"), false)).toBe(false);
    expect(ruleHolds(rule("=", "maybe"), true)).toBe(false);
  });

  it("holds for else whatever the value is, and for nothing else when there is no value", () => {
    expect(ruleHolds(rule("else"), null)).toBe(true);
    expect(ruleHolds(rule("else"), undefined)).toBe(true);
    expect(ruleHolds(rule("else"), 12)).toBe(true);
    for (const op of ["=", "!=", ">", ">=", "<", "<="] as const) {
      expect(ruleHolds(rule(op, "0"), null)).toBe(false);
      expect(ruleHolds(rule(op, "0"), undefined)).toBe(false);
    }
  });
});

describe("valueAsColor in other forms", () => {
  it.each([
    ["rgb(300, 0, 0)", "#ff0000"],
    ["rgb(255 136 0)", "#ff8800"],
    ["RGB(255,136,0)", "#ff8800"],
    ["rgba(255,136,0,1)", "#ff8800"],
    ["rgb(255,136,0,50%)", "#ff880080"],
    ["rgb(255,136,0 / 0.5)", "#ff880080"],
    ["  #ABC  ", "#aabbcc"],
    ["abc", "#aabbcc"],
    ["#112233", "#112233"],
    ["#11223344", "#11223344"],
    // Digits alone are a number: a 3-digit hex colour needs its # (or a letter) to be read as hex.
    ["123", "#00007b"],
    ["#123", "#112233"],
    ["0", "#000000"],
  ])("reads %j as %j", (input, expected) => {
    expect(valueAsColor(input)).toBe(expected);
  });

  it("reads a whole number as 0xRRGGBB, or 0xRRGGBBAA beyond three bytes", () => {
    expect(valueAsColor(0)).toBe("#000000");
    expect(valueAsColor(0xffffff)).toBe("#ffffff");
    expect(valueAsColor(0xff8800ff)).toBe("#ff8800ff");
    expect(valueAsColor(0x1_0000_0000)).toBeNull();
    expect(valueAsColor(BigInt(0x99ccff))).toBe("#99ccff");
  });

  it.each([["", "an empty text"], ["#abcd", "four hex digits"], ["#12345", "five hex digits"], ["rgb(1,2)", "two channels"], ["blue", "a colour name"]])(
    "refuses %j (%s)", input => {
      expect(valueAsColor(input)).toBeNull();
    });

  it("refuses values that are not text or numbers", () => {
    for (const value of [null, undefined, {}, [], NaN, Infinity]) expect(valueAsColor(value)).toBeNull();
  });
});

describe("colorCss and colorToValue at their edges", () => {
  it("maps every theme name to its variable, in any case and with spaces", () => {
    for (const token of COLOR_TOKENS.filter(name => name !== "signal")) expect(colorCss(` ${token.toUpperCase()} `)).toBe(`var(--status-${token})`);
    expect(colorCss("SIGNAL")).toBe("var(--signal)");
    expect(colorCss("purple")).toBe("purple");
    expect(colorCss("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  });

  it("writes back text it cannot read as a colour unchanged, and ignores a colour's alpha", () => {
    expect(colorToValue("not a colour", 5)).toBe("not a colour");
    expect(colorToValue("99ccff", "text")).toBe("#99CCFF");
    expect(colorToValue("#99ccff80", "text")).toBe("#99CCFF");
    expect(colorToValue("#99ccff", 5n)).toBe(0x99ccff);
  });
});
