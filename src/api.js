// Same-origin reverse proxy is preferred. Only an exact, configured HTTPS origin
// (or local development) should serve the API; authentication is an HttpOnly cookie.
const configured = import.meta.env.VITE_API_URL || import.meta.env.REACT_APP_API_URL;
export const API_URL = (configured || window.location.origin).replace(/\/$/, "");

export function api(path, options = {}) {
  const { body, ...rest } = options;
  return fetch(API_URL + path, {
    ...rest,
    credentials: "include",
    cache: "no-store",
    ...(body !== undefined ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    } : {}),
  });
}
export async function responseError(response, fallback) {
  try { return (await response.json()).error || fallback; }
  catch { return fallback; }
}
export function socketURL() {
  const url = new URL(API_URL + "/ws");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}
