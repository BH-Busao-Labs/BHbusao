// Native bridge exposed by the Android WebView (never available on the web).
// The token is obtained at runtime and kept in memory only.
export interface BhBusaoBridge {
  apiOrigin(): string;
  issueSessionToken(): string;
}

declare global {
  interface Window {
    BHBusao?: BhBusaoBridge;
  }
}

export function bridge(): BhBusaoBridge | undefined {
  return typeof window !== "undefined" ? window.BHBusao : undefined;
}

let cachedToken: string | null = null;

export function sessionToken(): string | null {
  const b = bridge();
  if (!b) return null;
  if (!cachedToken) cachedToken = b.issueSessionToken();
  return cachedToken;
}

/** Fetch from the embedded loopback server when running natively, else null. */
export async function localFetch(path: string): Promise<Response | null> {
  const b = bridge();
  const token = sessionToken();
  if (!b || !token) return null;
  return fetch(`${b.apiOrigin()}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}
