import { describe, expect, it } from "vitest";
import * as sdk from "./index.js";
import * as core from "./core/index.js";
import * as react from "./react/index.js";

// The names other packages import from the SDK, so that moving or dropping one is a decision, not an accident. A name may
// be added without touching this list.
const SDK_EXPORTS = [
  // the client
  "ScadexClient", "Client", "MODULE_IDS", "ScadexApiError", "WebSocketManager", "applyAlarmFrame", "ReplayModeError", "REPLAY_ON_MESSAGE",
  "GATEWAY_TIME_TAG", "createAuthClient", "getAccessToken", "isAuthenticated", "isShelved",
  // roles
  "ROLES", "parseRole", "hasRole",
  // formatting and Show as
  "BITS_FORMAT", "formatTagValue", "formatScalarValue", "COLOR_FORMAT", "COLOR_MAP_PREFIX", "COLOR_TOKENS", "colorCss", "colorToValue",
  "isShowAsKeyword", "matchColorRule", "parseShowAs", "ruleHolds", "stringifyShowAs", "valueAsColor",
  // tag paths
  "DEFAULT_PROVIDER", "SYSTEM_PROVIDER", "SYSTEM_ROOT", "GATEWAY_DEFAULT_REF", "GATEWAY_DEFAULT_ROOT", "isReservedProviderName",
  "isValidProviderName", "normalizeProviderName", "splitTagPath", "providerOfPath", "localPath", "qualifyPath", "providerRootOf",
  "isProviderRoot", "isSystemPath", "isGatewayTagPath", "isDefaultRef", "resolveDefaultRef", "parentTagPath", "leafName", "childTagPath",
  "parseTagInput", "parseTypeInput", "sameTypeRef",
  // types
  "parseInstanceParams", "resolveRelativePath", "substituteParams", "normalizeParamKey", "buildBuiltins", "effectiveMembers",
  "effectiveParameters", "typeIsOrExtends", "descendantTypePaths", "memberSubstituteCtx", "scriptParamValues", "paramDataTypes",
  "scriptParamKind", "scriptParamValue",
];

describe("the package's entry points", () => {
  it("export what the dashboard and the apps import from @scadex.io/sdk", () => {
    expect(Object.keys(sdk)).toEqual(expect.arrayContaining(SDK_EXPORTS));
  });

  it("export nothing that is undefined", () => {
    for (const [name, exported] of Object.entries(sdk)) expect(exported, name).toBeDefined();
  });

  it("export the React hooks and providers from @scadex.io/sdk/react", () => {
    expect(Object.keys(react)).toEqual(expect.arrayContaining([
      "ScadexProvider", "useClient", "useTags", "useTag", "useTagValues", "useAlarms", "useReplay", "useReplaySelector", "useAuth",
      // kept for code that has not moved to ScadexProvider yet
      "WsProvider", "useWs",
    ]));
  });

  it("keep the network and React out of @scadex.io/sdk/core, which the gateway's tooling imports too", () => {
    expect(Object.keys(core)).toEqual(expect.arrayContaining([
      "parseInstanceParams", "resolveRelativePath", "substituteParams", "normalizeParamKey", "buildBuiltins",
    ]));
    expect(Object.keys(core)).not.toEqual(expect.arrayContaining(["ScadexClient", "useTag"]));
  });

  it("hand out the same function from the root as from the module that holds it", () => {
    expect(sdk.substituteParams).toBe(core.substituteParams);
    expect(sdk.parseInstanceParams).toBe(core.parseInstanceParams);
  });
});
