import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import App from "./App.jsx";
import { vi } from "vitest";

const result = (status, body = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

let sockets;
beforeEach(() => {
  sockets = [];
  global.fetch = vi.fn();
  global.WebSocket = class MockWebSocket {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.close = vi.fn();
      this.send = vi.fn();
      sockets.push(this);
    }
  };
  window.localStorage.clear();
  window.alert = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
});

test("does not trust a legacy localStorage identity or load private data before authentication", async () => {
  window.localStorage.setItem("user", "someone-else");
  fetch.mockResolvedValue(result(401));
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  expect(window.localStorage.getItem("user")).toBeNull();
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname).sort()).toEqual(["/auth/config", "/me"]);
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "alice" } });
  expect(sockets).toHaveLength(0);
});

test("successful login verifies the cookie, then fetches private data with credentials", async () => {
  let authenticated = false;
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/auth/config") return result(200, { emailAvailable: false });
    if (path === "/login") {
      expect(JSON.parse(options.body)).toEqual({ username: "alice", password: "long password" });
      authenticated = true;
      return result(200, { username: "alice" });
    }
    if (path === "/me") return authenticated ? result(200, { username: "alice" }) : result(401);
    if (path === "/users" || path === "/messages") {
      expect(authenticated).toBe(true);
      return result(200, []);
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "alice" } });
  fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "long password" } });
  fireEvent.click(screen.getByRole("button", { name: "Login" }));
  await screen.findByText("Select a chat to start messaging");
  await waitFor(() => expect(sockets).toHaveLength(1));
  expect(sockets[0].url).not.toContain("alice");
  expect(sockets[0].send).not.toHaveBeenCalled();
  expect(fetch.mock.calls.every(([, options]) => options.credentials === "include")).toBe(true);
  expect(window.localStorage.getItem("user")).toBeNull();
});

test("rejected credentials leave the UI logged out and no WebSocket opens", async () => {
  fetch.mockResolvedValue(result(401, { error: "Invalid credentials" }));
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "alice" } });
  fireEvent.change(screen.getByPlaceholderText("Password"), { target: { value: "wrong" } });
  fireEvent.click(screen.getByRole("button", { name: "Login" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("heading", { name: "Login" })).toBeInTheDocument();
  expect(sockets).toHaveLength(0);
});


test("recovery form passes only the entered recovery code and new password", async () => {
  fetch.mockImplementation(async (url, options) => {
    const path=new URL(url).pathname;
    if(path==="/auth/config")return result(200,{emailAvailable:false,minPasswordLength:6});
    if(path==="/me")return result(401);
    if(path==="/recovery/reset"){
      expect(JSON.parse(options.body)).toEqual({username:"alice",recoveryCode:"demo-code",newPassword:"demo42"});
      return result(204);
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);await screen.findByRole("heading",{name:"Login"});
  fireEvent.change(screen.getByPlaceholderText("Username"),{target:{value:"alice"}});
  fireEvent.click(screen.getByRole("button",{name:"Forgot password?"}));
  fireEvent.change(screen.getByLabelText("Recovery code"),{target:{value:"demo-code"}});
  fireEvent.change(screen.getByLabelText("Recovery new password"),{target:{value:"demo42"}});
  fireEvent.change(screen.getByLabelText("Confirm new password"),{target:{value:"demo42"}});
  fireEvent.click(screen.getByRole("button",{name:"Reset password"}));
  await screen.findByRole("heading",{name:"Login"});
  expect(sockets).toHaveLength(0);
});

test("registration waits for config, validates email and passwords, and sends six-character password", async () => {
  let resolveConfig;
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return await new Promise(resolve => { resolveConfig = resolve; });
    if (path === "/register") {
      expect(JSON.parse(options.body)).toEqual({ username: "demo-user", email: "demo@example.invalid", password: "demo42" });
      return result(201);
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  expect(screen.queryByPlaceholderText("Email address")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByRole("button", { name: "Register" })).toBeDisabled();
  resolveConfig(result(200, { emailAvailable: true, minPasswordLength: 6 }));
  await screen.findByPlaceholderText("Email address");
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "demo-user" } });
  const password = screen.getByPlaceholderText("Password");
  const confirmation = screen.getByPlaceholderText("Confirm password");
  fireEvent.change(password, { target: { value: "short" } });
  fireEvent.change(confirmation, { target: { value: "short" } });
  fireEvent.click(screen.getByRole("button", { name: "Register" }));
  expect(screen.getByRole("alert")).toHaveTextContent("valid email");
  fireEvent.change(screen.getByPlaceholderText("Email address"), { target: { value: "demo@example.invalid" } });
  fireEvent.click(screen.getByRole("button", { name: "Register" }));
  expect(screen.getByRole("alert")).toHaveTextContent("at least 6");
  fireEvent.change(password, { target: { value: "demo42" } });
  expect(password).toHaveAttribute("type", "password");
  fireEvent.click(screen.getByRole("button", { name: "Show password", exact: true }));
  expect(password).toHaveAttribute("type", "text");
  expect(password).toHaveValue("demo42");
  fireEvent.click(screen.getByRole("button", { name: "Hide password", exact: true }));
  expect(password).toHaveAttribute("type", "password");
  fireEvent.click(screen.getByRole("button", { name: "Register" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Passwords do not match");
  fireEvent.change(confirmation, { target: { value: "demo42" } });
  expect(fetch.mock.calls.filter(([url]) => new URL(url).pathname === "/register")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Register" }));
  await screen.findByRole("heading", { name: "Resend verification" });
  expect(screen.getByRole("status")).toHaveTextContent("Check your inbox");
  expect(screen.getByPlaceholderText("Password")).toHaveValue("");
});

test("failed auth config blocks registration until a successful retry", async () => {
  let attempts = 0;
  fetch.mockImplementation(async url => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return ++attempts === 1 ? result(503) : result(200, { emailAvailable: true, minPasswordLength: 6 });
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(screen.getByRole("button", { name: "Register" })).toBeDisabled();
  fireEvent.click(retry);
  await screen.findByPlaceholderText("Email address");
  expect(screen.getByRole("button", { name: "Register" })).toBeEnabled();
});

test("email reset checks six-character password confirmation", async () => {
  const token = "a".repeat(64);
  window.history.replaceState(null, "", "/#reset-email=" + token);
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return result(200, { emailAvailable: true, minPasswordLength: 6 });
    if (path === "/email/reset/confirm") {
      expect(JSON.parse(options.body)).toEqual({ token, newPassword: "demo42" });
      return result(204);
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Reset your password" });
  expect(window.location.hash).toBe("");
  fireEvent.change(screen.getByPlaceholderText("New password"), { target: { value: "demo42" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Passwords do not match");
  fireEvent.change(screen.getByPlaceholderText("Confirm new password"), { target: { value: "demo42" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
  await screen.findByRole("heading", { name: "Login" });
});

test("email recovery needs only username and shows masked destination after Gmail acceptance", async () => {
  const receipt = "b".repeat(64);
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return result(200, { emailAvailable: true, minPasswordLength: 6, mailReceipts: true });
    if (path === "/email/reset/request") {
      expect(JSON.parse(options.body)).toEqual({ username: "demo-user" });
      return result(202, { mailStatus: "queued", mailReceipt: receipt, emailHint: "****mo@****" });
    }
    if (path === "/email/status") {
      expect(JSON.parse(options.body)).toEqual({ receipt });
      return result(200, { mailStatus: "sent" });
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "demo-user" } });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  expect(screen.queryByPlaceholderText("Registered email address")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "Send reset link" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("accepted by Gmail"));
  expect(screen.getByRole("status")).toHaveTextContent("****mo@****");
  expect(screen.getByRole("status")).not.toHaveTextContent("demo@example.invalid");
  expect(screen.queryByText("If your account has a verified email")).not.toBeInTheDocument();
});

test("email recovery reports a failed Gmail send rather than claiming success", async () => {
  fetch.mockImplementation(async (url) => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return result(200, { emailAvailable: true, minPasswordLength: 6 });
    if (path === "/email/reset/request") return result(202, { mailStatus: "queued", mailReceipt: "c".repeat(64), emailHint: "****mo@****" });
    if (path === "/email/status") return result(200, { mailStatus: "failed" });
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "demo-user" } });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Send reset link" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("could not be sent"));
});

test("unknown email delivery status does not claim the email was sent", async () => {
  fetch.mockImplementation(async url => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return result(200, { emailAvailable: true, minPasswordLength: 6 });
    if (path === "/email/reset/request") return result(202, { mailStatus: "queued", mailReceipt: "d".repeat(64), emailHint: "demo@example.invalid" });
    if (path === "/email/status") return result(404);
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "demo-user" } });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  fireEvent.click(await screen.findByRole("button", { name: "Send reset link" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("delivery to your registered email has not been confirmed"));
  expect(screen.getByRole("button", { name: "Check email send status" })).toBeEnabled();
  expect(screen.getByRole("status")).not.toHaveTextContent("demo@example.invalid");
});


test("email recovery rejects blank usernames and explains unverified email without claiming a send", async () => {
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/me") return result(401);
    if (path === "/auth/config") return result(200, { emailAvailable: true, minPasswordLength: 6 });
    if (path === "/email/reset/request") {
      expect(JSON.parse(options.body)).toEqual({ username: "pending-user" });
      return result(409, { error: "Your registered email is not verified. Use Resend verification." });
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await screen.findByRole("heading", { name: "Login" });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  const button = await screen.findByRole("button", { name: "Send reset link" });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText("Username"), { target: { value: "pending-user" } });
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("not verified"));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Check email send status" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Resend verification" })).toBeEnabled();
});
