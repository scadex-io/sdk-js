import { describe, expect, it } from "vitest";
import { ROLES, hasRole, parseRole, type Role } from "./roles.js";

describe("ROLES", () => {
  it("run from the least to the most privileged, which is the order hasRole compares in", () => {
    expect([...ROLES]).toEqual(["viewer", "operator", "engineer", "admin"]);
  });
});

describe("hasRole", () => {
  // Rows are the role a person has, columns the minimum a page asks for: a role can do everything the ones before it can.
  const matrix: Record<Role, Record<Role, boolean>> = {
    viewer: { viewer: true, operator: false, engineer: false, admin: false },
    operator: { viewer: true, operator: true, engineer: false, admin: false },
    engineer: { viewer: true, operator: true, engineer: true, admin: false },
    admin: { viewer: true, operator: true, engineer: true, admin: true },
  };

  it.each(ROLES.flatMap(role => ROLES.map(minimum => [role, minimum] as const)))("%s against a minimum of %s", (role, minimum) => {
    expect(hasRole(role, minimum)).toBe(matrix[role][minimum]);
  });
});

describe("parseRole", () => {
  it.each(ROLES)("keeps the known role %s as it is", role => {
    expect(parseRole(role)).toBe(role);
  });

  // A session from a gateway without roles, or a role that was removed, must never grant more than the lowest.
  it.each([
    ["different case", "Admin"],
    ["padded", " admin "],
    ["an unknown name", "superuser"],
    ["an empty string", ""],
    ["undefined", undefined],
    ["null", null],
    ["a number", 3],
    ["an object", { role: "admin" }],
    ["an array holding a role", ["admin"]],
  ])("reads %s as the lowest role", (_label, input) => {
    expect(parseRole(input)).toBe("viewer");
  });
});
