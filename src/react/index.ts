/**
 * React hooks and providers for SCADEX SDK
 * Convenience layer for React applications
 */

// Primary API
export { ScadexProvider, useClient } from "./ScadexContext.js";
export { useTags } from "./useTags.js";
export { useTag } from "./useTag.js";
export type { UseTagResult } from "./useTag.js";
export { useTagValues } from "./useTagValues.js";
export { useAlarms } from "./useAlarms.js";
export { useReplay, useReplaySelector } from "./useReplay.js";
export { useAuth } from "./useAuth.js";

// Deprecated shims — kept for backward compatibility during migration
export { WsProvider, useWs } from "./WsContext.js";
