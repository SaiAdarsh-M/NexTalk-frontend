# NexTalk frontend

React chat client for the [NexTalk C++/Crow API](https://github.com/SaiAdarsh-M/NexTalk).
This version requires the corresponding authenticated backend.

## Local development

```sh
npm ci
REACT_APP_API_URL=http://localhost:18080 npm start
```

Run the backend with `FRONTEND_ORIGIN=http://localhost:3000`,
`AUTH_INSECURE_LOCAL_DEV=1`, and `PORT=18080`. Use the same hostname
on both origins; never enable insecure development cookies in production.

## Production

Prefer serving this frontend and proxying API paths and `/ws` under the same
HTTPS origin. Leave `REACT_APP_API_URL` unset for that deployment, or set it to
an exact HTTPS API origin with no trailing path. Configure the backend's exact
`FRONTEND_ORIGIN`, cookie policy, TLS, and persistent SQLite volume. Browsers
may reject cross-site cookies even if the backend is configured with
`AUTH_CROSS_SITE=1`; same-origin hosting avoids this problem.

The browser stores the server-issued opaque session only in an HttpOnly cookie.
React never reads a bearer token or stores authentication in localStorage.
All API calls include credentials. The UI verifies `/me` on startup and after
login, and checks the session while signed in. Legacy username storage is
removed. The WebSocket upgrade carries the cookie and the backend derives
the actor for each event. Logout revokes the session; changing a password or
deleting an account requires the current password and signs the user out.

Deploy the new frontend and backend together. Users must sign in again.
New passwords must contain at least 12 characters (server validates UTF-8 byte length).

## Development checks

```sh
npm test -- --watchAll=false --runInBand
npm run build
```

The tests cover server verification of persisted login state, invalid login,
credentialed requests, and WebSocket creation only after authentication.
