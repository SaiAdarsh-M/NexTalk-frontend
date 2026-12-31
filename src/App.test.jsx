import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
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

const chatMessage = (id, text, status = "sent", extra={}) => ({
  id, sender:"alice", receiver:"bob", text, status, time:"2026-12-29T00:00:00Z", ...extra,
});
const emit = (socket, event) => act(() => socket.onmessage({data: JSON.stringify(event)}));

test("authoritative socket snapshot overrides late initial HTTP history and contacts", async () => {
  let resolveUsers, resolveMessages;
  fetch.mockImplementation(async url => {
    const path = new URL(url).pathname;
    if(path==="/auth/config")return result(200,{emailAvailable:false});
    if(path==="/me")return result(200,{username:"alice"});
    if(path==="/users")return new Promise(resolve=>{resolveUsers=resolve;});
    if(path==="/messages")return new Promise(resolve=>{resolveMessages=resolve;});
    if(path==="/setActiveChat")return result(204);
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await waitFor(()=>expect(sockets).toHaveLength(1));
  await waitFor(()=>expect(resolveMessages).toBeTypeOf("function"));
  const a=sockets[0];
  act(()=>a.onopen());
  emit(a,{type:"chat_snapshot",users:["alice","bob"],messages:[chatMessage("fresh","Current snapshot","seen")]});
  await act(async()=>{
    resolveUsers(result(200,["alice","stale-contact"]));
    resolveMessages(result(200,[chatMessage("stale","Outdated history")]));
  });
  fireEvent.click(await screen.findByText("bob",{exact:true}));
  expect(screen.getAllByText("Current snapshot").length).toBeGreaterThan(0);
  expect(screen.queryByText("Outdated history")).not.toBeInTheDocument();
  expect(screen.queryByText("stale-contact")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Seen")).toBeInTheDocument();
  // Delivery and duplicate message events must never lower a read receipt.
  emit(a,{type:"delivered",id:"fresh"});
  emit(a,{type:"message",...chatMessage("fresh","Current snapshot","sent")});
  expect(screen.getByLabelText("Seen")).toBeInTheDocument();
  emit(a,{type:"new_user",user:"new-contact"});
  expect(screen.getByText("new-contact",{exact:true})).toBeInTheDocument();
});

test("socket reconnect replaces history, catches missed messages and closes deleted contacts", async () => {
  fetch.mockImplementation(async url => {
    const path=new URL(url).pathname;
    if(path==="/auth/config")return result(200,{emailAvailable:false});
    if(path==="/me")return result(200,{username:"alice"});
    if(path==="/users")return result(200,["alice","bob"]);
    if(path==="/messages")return result(200,[]);
    if(path==="/setActiveChat")return result(204);
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await waitFor(()=>expect(sockets).toHaveLength(1));
  const a=sockets[0];
  act(()=>a.onopen());
  emit(a,{type:"chat_snapshot",users:["alice","bob"],messages:[chatMessage("old","Old message")]});
  fireEvent.click(await screen.findByText("bob",{exact:true}));
  expect(screen.getAllByText("Old message").length).toBeGreaterThan(0);
  emit(a,{type:"delivered",id:"old"});
  expect(screen.getByLabelText("Delivered")).toBeInTheDocument();
  a.readyState=3;
  await act(async()=>{await a.onclose();});
  expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
  const input=screen.getByPlaceholderText("Type a message");
  fireEvent.change(input,{target:{value:"Keep my draft"}});
  fireEvent.click(screen.getByRole("button",{name:"Send message"}));
  expect(input).toHaveValue("Keep my draft");
  await waitFor(()=>expect(sockets).toHaveLength(2),{timeout:3000});
  const b=sockets[1];
  act(()=>b.onopen());
  const offline=chatMessage("missed","Missed message","delivered",{sender:"bob",receiver:"alice"});
  emit(b,{type:"chat_snapshot",users:["alice","bob","carol"],messages:[offline]});
  expect(screen.queryByText("Old message")).not.toBeInTheDocument();
  expect(screen.getAllByText("Missed message").length).toBeGreaterThan(0);
  expect(screen.getByText("carol",{exact:true})).toBeInTheDocument();
  await waitFor(()=>expect(b.send).toHaveBeenCalledWith(JSON.stringify({type:"seen",id:"missed"})));
  // A single visible-message effect should send the receipt once.
  expect(b.send.mock.calls.filter(([payload])=>JSON.parse(payload).type==="seen")).toHaveLength(1);
  fireEvent.keyDown(input,{key:"Enter"});
  expect(b.send).toHaveBeenCalledWith(JSON.stringify({type:"message",receiver:"bob",text:"Keep my draft"}));
  expect(input).toHaveValue("");
  fireEvent.click(screen.getByLabelText("Back to contacts"));
  expect(screen.getByText("Select a chat to start messaging")).toBeInTheDocument();
  expect(input).toBeDisabled();
  fireEvent.click(screen.getByText("bob",{exact:true}));
  emit(b,{type:"chat_snapshot",users:["alice","carol"],messages:[]});
  expect(screen.getByText("Select a chat to start messaging")).toBeInTheDocument();
  expect(screen.queryByText("bob",{exact:true})).not.toBeInTheDocument();
});

test("reloaded deleted message cannot be deleted globally again or counted unread", async () => {
  fetch.mockImplementation(async url=>{
    const path=new URL(url).pathname;
    if(path==="/auth/config")return result(200,{emailAvailable:false});
    if(path==="/me")return result(200,{username:"alice"});
    if(path==="/users")return result(200,["alice","bob"]);
    if(path==="/messages")return result(200,[]);
    if(path==="/setActiveChat")return result(204);
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await waitFor(()=>expect(sockets).toHaveLength(1));
  const a=sockets[0];
  act(()=>a.onopen());
  emit(a,{type:"chat_snapshot",users:["alice","bob"],messages:[
    chatMessage("deleted","This message was deleted","delivered",{deleted:true}),
  ]});
  fireEvent.click(await screen.findByText("bob",{exact:true}));
  const bubble=screen.getAllByText("This message was deleted").find(el=>el.closest(".chat-bubble"));
  expect(bubble).toBeTruthy();
  fireEvent.contextMenu(bubble);
  expect(screen.getByText("Delete for me")).toBeInTheDocument();
  expect(screen.queryByText("Delete for everyone")).not.toBeInTheDocument();
});

async function openWorkspace(messages = []) {
  fetch.mockImplementation(async url => {
    const path = new URL(url).pathname;
    if (path === "/auth/config") return result(200, { emailAvailable: false, minPasswordLength: 6 });
    if (path === "/me") return result(200, { username: "alice", emailAvailable: false, mfaAvailable: false });
    if (path === "/users") return result(200, ["alice", "bob", "carol", "dave"]);
    if (path === "/messages") return result(200, messages);
    if (path === "/setActiveChat") return result(204);
    throw Error("Unexpected endpoint");
  });
  render(<App />);
  await waitFor(() => expect(sockets).toHaveLength(1));
  const socket = sockets[0];
  act(() => socket.onopen());
  emit(socket, { type: "chat_snapshot", users: ["alice", "bob", "carol", "dave"], messages });
  emit(socket, { type: "online_list", users: ["alice", "bob"] });
  return socket;
}

test("contact search and unread/online filters show only matching contacts", async () => {
  await openWorkspace([chatMessage("unread", "Unread note", "delivered", { sender: "carol", receiver: "alice" })]);
  expect(screen.getByRole("button", { name: /Chat with carol, 1 unread/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Chat with alice/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search contacts" }), { target: { value: "BO" } });
  expect(screen.getByRole("button", { name: "Chat with bob" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Chat with carol/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  fireEvent.click(screen.getByRole("button", { name: /^Unread/ }));
  expect(screen.getByRole("button", { name: /Chat with carol/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Chat with bob" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Online" }));
  expect(screen.getByRole("button", { name: "Chat with bob" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Chat with carol/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(screen.getByRole("button", { name: "Chat with dave" })).toBeInTheDocument();
});

test("theme preference is stored locally without changing authentication, and account controls are accessible", async () => {
  await openWorkspace();
  const shell = document.querySelector(".chat-shell");
  expect(shell).toHaveAttribute("data-theme", "dark");
  fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
  expect(shell).toHaveAttribute("data-theme", "light");
  expect(window.localStorage.getItem("nextalk-theme")).toBe("light");
  expect(window.localStorage.getItem("user")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Account settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  const dialog = screen.getByRole("dialog", { name: "Change password" });
  fireEvent.change(screen.getByPlaceholderText("Old Password"), { target: { value: "temporary" } });
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Account settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(screen.getByPlaceholderText("Old Password")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Close change password" }));
  fireEvent.click(screen.getByRole("button", { name: "Account settings" }));
  fireEvent.click(screen.getByRole("button", { name: "Account security" }));
  expect(screen.getByRole("dialog", { name: "Account security" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close account security" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("visible message options work with keyboard and preserve existing delete payloads", async () => {
  const socket = await openWorkspace([chatMessage("owned", "An owned message", "seen")]);
  fireEvent.click(screen.getByRole("button", { name: "Chat with bob" }));
  const options = await screen.findByRole("button", { name: "Message options" });
  fireEvent.click(options);
  expect(screen.getByRole("button", { name: "Delete for everyone" })).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("button", { name: "Delete for everyone" }), { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Delete for everyone" })).not.toBeInTheDocument();
  expect(options).toHaveFocus();
  fireEvent.click(options);
  fireEvent.click(screen.getByRole("button", { name: "Delete for me" }));
  expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: "delete_for_me", id: "owned" }));
  expect(screen.queryByRole("button", { name: "Delete for everyone" })).not.toBeInTheDocument();
});


test("paged history skips full HTTP history, preserves total unread and merges only requested older pages", async () => {
  fetch.mockImplementation(async url => {
    const path = new URL(url).pathname;
    if (path === "/auth/config") return result(200, { emailAvailable: false, pagedHistory: true });
    if (path === "/me") return result(200, { username: "alice" });
    if (path === "/setActiveChat") return result(204);
    throw Error("Unexpected full-history request");
  });
  render(<App />);
  await waitFor(() => expect(sockets).toHaveLength(1));
  const socket = sockets[0];
  act(() => socket.onopen());
  const latest = chatMessage("latest", "Newest note", "delivered", { sender: "bob", receiver: "alice" });
  const before = { time: latest.time, id: latest.id };
  emit(socket, { type: "chat_snapshot", users: ["alice", "bob", "carol"], pagedHistory: true,
    messages: [latest], conversations: [{ peer: "bob", unread: 63, last: latest, before }] });
  expect(screen.getByRole("button", { name: "Chat with bob, 63 unread" })).toBeInTheDocument();
  expect(socket.url).toContain("history=paged");
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).not.toContain("/messages");
  fireEvent.click(screen.getByRole("button", { name: "Chat with bob, 63 unread" }));
  expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: "seen", id: "latest" }));
  emit(socket, { type: "chat_summary", peer: "bob", unread: 62, last: { ...latest, status: "seen" } });
  fireEvent.click(screen.getByRole("button", { name: "Load older messages" }));
  expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: "history_page", peer: "bob", beforeId: "latest", beforeTime: latest.time }));
  expect(screen.getByRole("button", { name: "Loading older messages…" })).toBeDisabled();
  emit(socket, { type: "history_page", peer: "carol", beforeId: "latest", beforeTime: latest.time,
    messages: [chatMessage("wrong", "Unrequested page")], before: null });
  expect(screen.queryByText("Unrequested page")).not.toBeInTheDocument();
  const live = chatMessage("live", "Live note", "delivered", { time: "2026-12-29T00:01:00Z" });
  emit(socket, { type: "message", ...live });
  emit(socket, { type: "chat_summary", peer: "bob", unread: 62, last: live });
  const older = chatMessage("older", "Older note", "seen", { time: "2026-12-28T00:00:00Z" });
  const response = { type: "history_page", peer: "bob", beforeId: "latest", beforeTime: latest.time,
    messages: [older, latest], before: null };
  emit(socket, response);
  emit(socket, response);
  expect([...document.querySelectorAll(".nt-message-text")].map(el => el.textContent)).toEqual(["Older note", "Newest note", "Live note"]);
  expect(screen.queryByRole("button", { name: "Load older messages" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Chat with bob, 62 unread" })).toBeInTheDocument();
  // A new authoritative snapshot invalidates previous pages and requests.
  emit(socket, { type: "chat_snapshot", users: ["alice", "bob"], pagedHistory: true, messages: [live],
    conversations: [{ peer: "bob", unread: 0, last: live, before: null }] });
  emit(socket, response);
  expect(screen.queryByText("Older note")).not.toBeInTheDocument();
});


test("reply and edit respect original ownership, confirmations, and quote invalidation", async () => {
  const socket = await openWorkspace();
  const own = chatMessage("own", "Own original", "seen");
  const incoming = chatMessage("incoming", "Incoming original", "seen", { sender: "bob", receiver: "alice" });
  emit(socket, { type: "chat_snapshot", users: ["alice", "bob"], messages: [own, incoming], messageActions: true });
  const fallback = fetch.getMockImplementation();
  let replySuccess = false, edited = false;
  fetch.mockImplementation(async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/send") {
      expect(JSON.parse(options.body)).toEqual({ receiver: "bob", text: "My reply", replyTo: incoming.id });
      return replySuccess ? result(201, { id: "reply" }) : result(400, { error: "Reply unavailable" });
    }
    if (path === "/messages/edit") {
      expect(JSON.parse(options.body)).toEqual({ id: own.id, text: "Changed own message" });
      edited = true;
      return result(204);
    }
    return fallback(url, options);
  });
  fireEvent.click(screen.getByRole("button", { name: "Chat with bob" }));
  const options = id => document.querySelector(`[data-message-id="${id}"] .nt-message-options`);
  fireEvent.click(options(incoming.id));
  expect(screen.queryByRole("button", { name: "Edit message" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  expect(screen.getByText("Replying to bob")).toBeInTheDocument();
  const input = screen.getByRole("textbox", { name: "Type a message" });
  fireEvent.change(input, { target: { value: "My reply" } });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Reply unavailable"));
  expect(input).toHaveValue("My reply");
  replySuccess = true;
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(input).toHaveValue(""));
  emit(socket, { type: "message", ...chatMessage("reply", "My reply", "delivered", {
    replyTo: incoming.id, reply: { sender: "bob", text: "Incoming original" },
  }) });
  expect(document.querySelector('[data-message-id="reply"] .nt-reply-quote').textContent).toContain("Incoming original");
  emit(socket, { type: "message_edited", id: incoming.id, text: "Updated incoming", editedAt: incoming.time });
  expect(document.querySelector('[data-message-id="reply"] .nt-reply-quote').textContent).toContain("Updated incoming");
  emit(socket, { type: "delete", id: incoming.id });
  expect(document.querySelector('[data-message-id="reply"] .nt-reply-quote').textContent).toBe("Original message unavailable");
  fireEvent.click(options(own.id));
  fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
  const edit = screen.getByRole("textbox", { name: "Edited message" });
  expect(edit).toHaveValue("Own original");
  fireEvent.change(edit, { target: { value: "Changed own message" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(edited).toBe(true));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit message" })).not.toBeInTheDocument());
  emit(socket, { type: "message_edited", id: own.id, text: "Changed own message", editedAt: own.time });
  const bubble = document.querySelector('[data-message-id="own"]');
  expect(bubble).toHaveTextContent("Changed own message");
  expect(bubble).toHaveTextContent("Edited");
  expect(bubble.querySelector('[aria-label="Seen"]')).toBeInTheDocument();
});
