import { describe, expect, it } from "vitest";
import { BITS_FORMAT, formatScalarValue, formatTagValue } from "./tag-value.js";
import type { TagValueMessage } from "../client/websocket.js";

describe("formatScalarValue with structured values", () => {
  it("shows the members of a structure", () => {
    expect(formatScalarValue({ Name: "Pump", Speed: 42 })).toBe("{Name: Pump, Speed: 42}");
  });

  it("stops after a few members", () => {
    expect(formatScalarValue({ a: 1, b: 2, c: 3, d: 4, e: 5 })).toBe("{a: 1, b: 2, c: 3, d: 4, …}");
  });

  it("does not open nested values", () => {
    expect(formatScalarValue({ inner: { x: 1 }, list: [1, 2, 3], gone: null })).toBe("{inner: {…}, list: [3], gone: null}");
  });

  it("keeps a long one short", () => {
    expect(formatScalarValue({ text: "x".repeat(200), other: "y".repeat(200), more: "z".repeat(200) }).length).toBeLessThanOrEqual(80);
  });

  it("still collapses arrays and shows an empty structure", () => {
    expect(formatScalarValue([1, 2])).toBe("[…]");
    expect(formatScalarValue({})).toBe("{}");
  });
});

describe("formatScalarValue with the bits format", () => {
  it("gives the plain word, for where circles won't fit", () => {
    expect(formatScalarValue(2341, { formatString: BITS_FORMAT })).toBe("2341");
    expect(formatScalarValue(0, { formatString: BITS_FORMAT })).toBe("0");
  });

  it("keeps the unit", () => {
    expect(formatScalarValue(5, { formatString: BITS_FORMAT, unit: "flags" })).toBe("5 flags");
  });

  it("doesn't change how other values read", () => {
    expect(formatScalarValue("idle", { formatString: BITS_FORMAT })).toBe("idle");
  });
});

describe("formatScalarValue by the shape of the value", () => {
  it.each([
    [null, ""],
    [undefined, ""],
    [true, "TRUE"],
    [false, "FALSE"],
    ["idle", "idle"],
    ["", ""],
    [0, "0"],
  ])("shows %j as %j", (value, shown) => {
    expect(formatScalarValue(value)).toBe(shown);
  });

  it("keeps a unit off what is not a quantity", () => {
    expect(formatScalarValue(true, { unit: "bar" })).toBe("TRUE");
    expect(formatScalarValue(null, { unit: "bar" })).toBe("");
    expect(formatScalarValue({ a: 1 }, { unit: "bar" })).toBe("{a: 1}");
  });

  it("puts the unit after a number or a text, and leaves it off when there is none", () => {
    expect(formatScalarValue(12.5, { formatString: "0.0", unit: "bar" })).toBe("12.5 bar");
    expect(formatScalarValue("run", { unit: "mode" })).toBe("run mode");
    expect(formatScalarValue(12.5, { formatString: "0.0", unit: "" })).toBe("12.5");
    expect(formatScalarValue(12.5, { formatString: "0.0", unit: null })).toBe("12.5");
  });

  it.each([
    [1234.5, "0,0.00", "1,234.50"],
    [1234.567, "0,0", "1,235"],
    [0.256, "0.0%", "25.6%"],
    [-3.14159, "0.000", "-3.142"],
    [5, "0.0", "5.0"],
  ])("formats %j with the pattern %j as %j", (value, formatString, shown) => {
    expect(formatScalarValue(value, { formatString })).toBe(shown);
  });

  it("falls back to two decimals from 1 up, four below, and a bare 0 when there is no pattern", () => {
    expect(formatScalarValue(12.3456)).toBe("12.35");
    expect(formatScalarValue(-12.3456)).toBe("-12.35");
    expect(formatScalarValue(1)).toBe("1.00");
    expect(formatScalarValue(0.5)).toBe("0.5000");
    expect(formatScalarValue(-0.00012)).toBe("-0.0001");
    expect(formatScalarValue(0)).toBe("0");
  });

  it("falls back the same way for a blank pattern", () => {
    expect(formatScalarValue(12.3456, { formatString: "   " })).toBe("12.35");
    expect(formatScalarValue(12.3456, { formatString: null })).toBe("12.35");
    expect(formatScalarValue(12.3456, { formatString: "" })).toBe("12.35");
  });

  it("groups thousands in a large number by the machine's locale, keeping two decimals at most", () => {
    // The separators depend on the locale of whoever runs this, so only the digits are compared.
    expect(formatScalarValue(1234.5678).replace(/\D/g, "")).toBe("123457");
    expect(formatScalarValue(-98765).replace(/\D/g, "")).toBe("98765");
    expect(formatScalarValue(-98765)).toMatch(/^[-\u2212]/);
  });

  it("reads a bits pattern with spaces around it as bits, and a colour with spaces as a colour", () => {
    expect(formatScalarValue(5, { formatString: " bits " })).toBe("5");
    expect(formatScalarValue("#ff8800", { formatString: " color " })).toBe("#FF8800");
  });
});

describe("formatScalarValue with Show as that cannot apply", () => {
  it("shows a structure as a structure even when the tag is set to show colours", () => {
    expect(formatScalarValue({ x: 1 }, { formatString: "color" })).toBe("{x: 1}");
  });

  it("shows a value as it comes when the colour setting is unreadable", () => {
    expect(formatScalarValue(7, { formatString: "colors:{broken" })).toBe("7.00");
  });
});

describe("formatTagValue", () => {
  const msg = (over: Partial<TagValueMessage> = {}): TagValueMessage => ({ path: "Plant.Level", value: 12.5, quality: "Good", timestamp: 1, ...over });
  const numericOf = (formatString: string, engUnit = "") => ({ numeric: { formatString, engUnit } });
  const tag = numericOf("0.0", "m");

  it("shows the fallback, a dash by default, when there is no message or no value", () => {
    expect(formatTagValue(undefined)).toBe("—");
    expect(formatTagValue(null)).toBe("—");
    expect(formatTagValue(msg({ value: null }))).toBe("—");
    expect(formatTagValue(msg({ value: undefined }))).toBe("—");
    expect(formatTagValue(null, tag, { fallback: "n/a" })).toBe("n/a");
    expect(formatTagValue(msg({ value: null }), tag, { fallback: "" })).toBe("");
  });

  it("does not take a value of zero, false or an empty text for a missing one", () => {
    expect(formatTagValue(msg({ value: 0 }))).toBe("0");
    expect(formatTagValue(msg({ value: false }))).toBe("FALSE");
    expect(formatTagValue(msg({ value: "" }))).toBe("");
  });

  it("uses the tag's pattern and unit", () => {
    expect(formatTagValue(msg(), tag)).toBe("12.5 m");
    expect(formatTagValue(msg())).toBe("12.50");
  });

  it("lets what the gateway sent with the value win over the tag's own settings", () => {
    expect(formatTagValue(msg({ format: "0.000", unit: "bar" }), tag)).toBe("12.500 bar");
    expect(formatTagValue(msg({ unit: "bar" }), tag)).toBe("12.5 bar");
  });

  it("can leave out the pattern or the unit", () => {
    expect(formatTagValue(msg(), tag, { format: false })).toBe("12.50 m");
    expect(formatTagValue(msg(), tag, { unit: false })).toBe("12.5");
    expect(formatTagValue(msg({ unit: "bar" }), tag, { unit: false, format: false })).toBe("12.50");
  });

  it("shows the gateway's own formatting when it sent one, unless asked not to", () => {
    const sent = msg({ formattedValue: "12,5 m (hoog)" });
    expect(formatTagValue(sent, tag)).toBe("12,5 m (hoog)");
    expect(formatTagValue(sent, tag, { preferServer: false })).toBe("12.5 m");
    // Nothing sent is not a formatting: an empty text falls back to formatting here.
    expect(formatTagValue(msg({ formattedValue: "" }), tag)).toBe("12.5 m");
  });

  it("formats a structure or a colour setting the same way a scalar is", () => {
    expect(formatTagValue(msg({ value: { Name: "Pump", Speed: 42 } }))).toBe("{Name: Pump, Speed: 42}");
    expect(formatTagValue(msg({ value: 0xff8800 }), numericOf("color"))).toBe("#FF8800");
  });
});
