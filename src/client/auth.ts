/**
 * Authentication using better-auth
 * Framework-agnostic client for SCADEX Gateway
 */

import { createAuthClient as createBetterAuthClient } from "better-auth/client";
import type { AuthClient } from "better-auth/client";

export function createAuthClient(baseUrl: string) {
  return createBetterAuthClient({
    baseURL: baseUrl.replace(/\/$/, ""),
    basePath: "/api/auth",
  });
}

export type { AuthClient };

/**
 * Get access token from better-auth session
 * Works in both browser and Node environments
 */
export function getAccessToken(): string | null {
  if (typeof window === "undefined") {
    // Node.js environment - tokens would need to come from elsewhere
    return null;
  }

  // Try multiple possible keys for better-auth token storage
  const possibleKeys = [
    "better-auth.session_token",
    "auth:token",
    "authjs.session-token",
    "session",
  ];

  for (const key of possibleKeys) {
    const token = window.localStorage.getItem(key);
    if (token) {
      return token;
    }
  }

  // Try to get from sessionStorage as well
  for (const key of possibleKeys) {
    const token = window.sessionStorage.getItem(key);
    if (token) {
      return token;
    }
  }

  return null;
}

/**
 * Check if user is authenticated
 */
export function isAuthenticated(): boolean {
  return !!getAccessToken();
}
