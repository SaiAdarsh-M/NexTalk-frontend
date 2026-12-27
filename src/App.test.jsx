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
    if(path==="/auth/config")return result(200,{emailAvailable:false});
    if(path==="/me")return result(401);
    if(path==="/recovery/reset"){
      expect(JSON.parse(options.body)).toEqual({username:"alice",recoveryCode:"demo-code",newPassword:"long recovery password"});
      return result(204);
    }
    throw Error("Unexpected endpoint");
  });
  render(<App />);await screen.findByRole("heading",{name:"Login"});
  fireEvent.change(screen.getByPlaceholderText("Username"),{target:{value:"alice"}});
  fireEvent.click(screen.getByRole("button",{name:"Forgot password?"}));
  fireEvent.change(screen.getByLabelText("Recovery code"),{target:{value:"demo-code"}});
  fireEvent.change(screen.getByLabelText("Recovery new password"),{target:{value:"long recovery password"}});
  fireEvent.click(screen.getByRole("button",{name:"Reset password"}));
  await screen.findByRole("heading",{name:"Login"});
  expect(sockets).toHaveLength(0);
});
