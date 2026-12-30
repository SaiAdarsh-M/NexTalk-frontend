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
  url.searchParams.set("history", "paged");
  return url.href;
}

// A 202/201 only means the request was accepted. Receipt status comes from the
// background Gmail worker. Treat old servers, expired receipts and outages as unknown.
export async function readMailReceipt(response) {
  try {
    const data = await response.json();
    // Never render a raw email in a public recovery notice, even if an older
    // or misconfigured backend returns unexpected data.
    const emailHint = typeof data.emailHint === "string" && /^\*{4}(?:[a-zA-Z0-9._%+-]{2})?@\*{4}$/.test(data.emailHint) ? data.emailHint : null;
    if (data.mailStatus === "failed") return { status: "failed", receipt: null, emailHint };
    if (data.mailStatus === "queued" && /^[a-f0-9]{64}$/.test(data.mailReceipt)) {
      return { status: "queued", receipt: data.mailReceipt, emailHint };
    }
  } catch { /* legacy text responses */ }
  return { status: "unknown", receipt: null };
}

export async function pollMailStatus(receipt, attempts = 12) {
  for (let i = 0; i < attempts; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 1500));
    try {
      const res = await api("/email/status", { body: { receipt }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) return "unknown";
      const { mailStatus } = await res.json();
      if (mailStatus === "sent" || mailStatus === "failed") return mailStatus;
      if (mailStatus !== "queued") return "unknown";
    } catch { return "unknown"; }
  }
  return "queued";
}

export function mailStatusMessage(status, email, kind) {
  const action = kind === "recovery" ? "Password reset link" : "Verification email";
  if (status === "sent") return `${action} sent to ${email} (accepted by Gmail). Check your inbox and Spam. ${kind === "recovery" ? "Open the link within 15 minutes to reset your password." : "Open the verification link before signing in."}`;
  if (status === "failed") return `${action} could not be sent${kind === "recovery" ? " to " + email : ""}. Please try again in a moment.`;
  if (status === "queued") return `${action} is queued for ${email}. Sending has not been confirmed yet.`;
  return `${action} delivery${kind === "recovery" ? " to " + email : ""} has not been confirmed. Check your inbox and Spam before requesting another email.`;
}

