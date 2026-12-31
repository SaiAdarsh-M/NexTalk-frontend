# NexTalk frontend

React + Vite chat client for the [NexTalk C++/Crow API](https://github.com/SaiAdarsh-M/NexTalk).
This version requires the corresponding authenticated backend.

## Local development

```sh
npm ci
VITE_API_URL=http://localhost:18080 npm start
```

Run the backend with `FRONTEND_ORIGIN=http://localhost:3000`,
`AUTH_INSECURE_LOCAL_DEV=1`, and `PORT=18080`. Use the same hostname
on both origins; never enable insecure development cookies in production.

## Production

Prefer serving this frontend and proxying API paths and `/ws` under the same
HTTPS origin. Leave `VITE_API_URL` and `REACT_APP_API_URL` unset for that deployment, or set `VITE_API_URL` to
an exact HTTPS API origin with no trailing path. Configure the backend's exact
`FRONTEND_ORIGIN`, cookie policy, TLS, and persistent SQLite volume. The backend's `AUTH_CROSS_SITE=1` mode uses partitioned secure cookies; older
browsers or stricter privacy settings may still reject cross-site cookies.
Same-origin hosting avoids this problem.

The browser stores the server-issued opaque session only in an HttpOnly cookie.
React never reads a bearer token or stores authentication in localStorage.
All API calls include credentials. The UI verifies `/me` on startup and after
login, and checks the session while signed in. Legacy username storage is
removed. The WebSocket upgrade carries the cookie and the backend derives
the actor for each event. Logout revokes the session; changing a password or
deleting an account requires the current password and signs the user out.

Deploy the new frontend and backend together. Users must sign in again.
New passwords require at least 6 Unicode code points and at most 1024 UTF-8 bytes; longer passwords are recommended. The client reads the server policy from /auth/config and blocks registration until the configuration is known.

## Development checks

```sh
npm test
npm run build
```

The tests cover server verification of persisted login state, invalid login,
credentialed requests, and WebSocket creation only after authentication.

## Hosting compatibility

Use Node 22.24.0 (see `.node-version`) and `npm ci && npm run build`.
Vite intentionally uses the existing `build/` directory, not `dist/`, so
existing static hosting can keep its current publish directory. The existing
`REACT_APP_API_URL` is a compatibility alias; prefer `VITE_API_URL` when
updating the Vercel or other static host build environment. Neither is a secret.
The checked-in `vercel.json` explicitly chooses Vite and the compatible
`build/` output, avoiding a stale Create React App framework preset.

## Account security and recovery

The matching backend supports one-time recovery codes, optional authenticator MFA, and optional Gmail API email verification/password recovery. Account security is available in the profile menu. Recovery codes are displayed once and must be saved offline. Authenticator setup uses a manual base32 key, standard six-digit time-based codes, and a saved recovery code; enrollment signs the user out. An email link is handled in the URL fragment and cleared from the browser address bar before submission. Email delivery needs backend OAuth configuration; no Gmail credential belongs in the browser. Existing users can enroll a verified email after reauthentication; new accounts must verify when the server enables email delivery.

Email recovery requires only the username. The backend sends only to the stored verified email and returns a fixed-mask hint showing at most the last two characters before @. The UI displays queued, accepted by Gmail, failed, or unconfirmed delivery; missing or unverified addresses produce errors without sending mail. This demo intentionally exposes limited account eligibility and a masked hint; privacy-sensitive production deployments should use uniform responses without account-specific hints or delivery status.


## Chat reliability

The frontend consumes the backend's ordered `chat_snapshot` on each WebSocket connection to restore missed history and contact changes. Older in-flight HTTP responses cannot overwrite the snapshot. Duplicate message events cannot downgrade read/delivery receipts, and reloaded deleted messages retain their deletion state. The chat screen distinguishes connecting/reconnecting from offline contacts; narrow layouts use a contacts view and a separate chat view with a back button. Enter sends a message, blank/oversized messages are rejected, and an unavailable connection keeps the draft. Tests simulate reconnects, late HTTP responses, delivery status, navigation and deleted-message menus.

## Conversation workspace

The signed-in interface includes contact search, All/Unread/Online filters,
conversation previews and timestamps, and an account menu with the existing
security controls. A compact one-pane layout is used on narrow screens. Message
options can be opened with either the visible options button or a context click;
keyboard users can dismiss the menu and account dialogs with Escape.

The light/dark preference is stored locally as `nextalk-theme` (a UI preference,
never an authentication credential). Dark mode is the default. The theme and chat
workspace do not change the API, cookie, authorization or WebSocket protocol.


### Longer conversations

With a compatible backend, NexTalk loads the latest 50 visible messages per conversation via its authenticated WebSocket. Select **Load older messages** to request the next page without losing the scroll position. Unread totals include older messages that have not been loaded, and live messages and receipts continue to arrive while paging. Reconnecting refreshes the latest pages; older pages can be requested again. Older servers retain their original full-history behavior. No message history is persisted in browser storage.


### Replies, edits and browser checks

Open the message options to reply to a visible message or edit your own non-deleted message. Replies show a live quote (or an unavailable notice if independently hidden/deleted). Editing retains the original send time and receipts; an Edited label appears after confirmed updates. Failed requests retain the draft; other users cannot edit your messages. These actions are enabled only when the backend advertises support in its chat snapshot.

Browser smoke tests use the built frontend, synthetic HTTP/socket data and Playwright Chromium, Firefox and WebKit in GitHub Actions. Both desktop and narrow mobile viewport checks cover the message menu, reply/edit, pagination and responsive navigation. Physical-device and production E2E checks are separate.
