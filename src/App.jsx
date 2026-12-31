import { useEffect, useState, useRef, useCallback } from "react";
import { api, responseError, socketURL, readMailReceipt, pollMailStatus, mailStatusMessage } from "./api";
import SecurityPanel from "./SecurityPanel.jsx";
import PasswordInput from "./PasswordInput.jsx";
import ChatWorkspace from "./ChatWorkspace.jsx";
import ChatDialog from "./ChatDialog.jsx";
import "./chat.css";

const validNewPassword = (value, minimum) =>
  Array.from(value).length >= minimum && new TextEncoder().encode(value).length <= 1024 && !value.includes("\0");
const validRegistrationEmail = value => {
  const at = value.indexOf("@");
  return value.length >= 5 && value.length <= 254 && at > 0 && at <= 64 &&
    /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z0-9.-]+$/.test(value) &&
    !value.includes("..") && value.indexOf(".", at + 1) > at + 1 && !value.endsWith(".");
};

function App() {
  const [messages, setMessages] = useState([]);
  const [messageActions, setMessageActions] = useState(false);
  const [replyId, setReplyId] = useState(null);
  const [replyBusy, setReplyBusy] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [history, setHistory] = useState(new Map());
  const historyRequests = useRef(new Map());
  const clearHistoryRequests = useCallback(() => {
    for (const request of historyRequests.current.values()) clearTimeout(request.timer);
    historyRequests.current.clear();
  }, []);
  const [text, setText] = useState("");
  const [username, setUsername] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [typingUser, setTypingUser] = useState("");
  const [menu, setMenu] = useState(null);
  const wsRef = useRef(null); // ✅ WebSocket reference
  const [contacts, setContacts] = useState([]);

  const activeChatRef = useRef(null);
  const [activeChat, setActiveChat] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [connectionState, setConnectionState] = useState("connecting");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [confirmRecoveryPassword, setConfirmRecoveryPassword] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [mailCheck, setMailCheck] = useState(null);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [deletedUsers, setDeletedUsers] = useState([]);
  const [showChangePass, setShowChangePass] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [otp, setOtp] = useState("");
  const [profile, setProfile] = useState({});
  const [showSecurity, setShowSecurity] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [email, setEmail] = useState("");
  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState(false);
  const [configAttempt, setConfigAttempt] = useState(0);
  const emailAvailable = config?.emailAvailable === true;
  // Older backends require 12. The current server advertises its policy.
  const minPassword = config?.minPasswordLength ?? 12;
  useEffect(() => {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 90000);
    let active = true;
    setConfig(null); setConfigError(false);
    (async () => {
      try {
        const res = await api("/auth/config", { signal: abort.signal });
        if (!res.ok) throw Error("Configuration unavailable");
        const data = await res.json();
        if (typeof data.emailAvailable !== "boolean") throw Error("Invalid configuration");
        if (active) setConfig({
          emailAvailable: data.emailAvailable,
          pagedHistory: data.pagedHistory === true,
          minPasswordLength: Number.isInteger(data.minPasswordLength) && data.minPasswordLength >= 6 && data.minPasswordLength <= 1024 ? data.minPasswordLength : 12,
        });
      } catch { if (active) setConfigError(true); }
      finally { clearTimeout(timeout); }
    })();
    return () => { active = false; abort.abort(); clearTimeout(timeout); };
  }, [configAttempt]);
  const switchAuthMode = mode => {
    setAuthMode(mode); setAuthError(""); setAuthNotice(""); setMailCheck(null);
    setPassword(""); setConfirmPassword(""); setOtp("");
    setRecoveryCode(""); setRecoveryPassword(""); setConfirmRecoveryPassword("");
  };
  const [emailLink, setEmailLink] = useState(()=>{
    const fragment=new URLSearchParams(window.location.hash.slice(1));
    for(const kind of ["verify-email","reset-email"]){const token=fragment.get(kind);if(token && /^[a-f0-9]{64}$/.test(token))return {kind,token};}
    return null;
  });
  useEffect(()=>{if(emailLink)window.history.replaceState(null,"",window.location.pathname+window.location.search);},[emailLink]);
  const generation = useRef(0);
  // A socket snapshot is ordered with live events; older HTTP fetches must not overwrite it.
  const snapshotGeneration = useRef(-1);
  const authChannel = useRef(null);
  // A server-confirmed session is the only source of authenticated identity.
  const clearSession = useCallback(() => {
    generation.current += 1;
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    setIsLoggedIn(false);
    setOtp(""); setProfile({}); setShowSecurity(false); setAuthMode("login"); setAuthNotice(""); setMailCheck(null);
    setRecoveryCode(""); setRecoveryPassword(""); setConfirmRecoveryPassword(""); setEmail(""); setEmailLink(null);
    setUsername("");
    setPassword(""); setConfirmPassword("");
    setOldPassword("");
    setNewPassword(""); setConfirmNewPassword("");
    setDeletePassword("");
    setOnlineUsers([]);
    setConnectionState("connecting");
    setContacts([]);
    setMessages([]);
    setMessageActions(false); setReplyId(null); setReplyBusy(false);
    setEditTarget(null); setEditText(""); setEditBusy(false); setEditError("");
    clearHistoryRequests(); setHistory(new Map());
    setActiveChat(null);
    setDeletedUsers([]);
    setText("");
    setTypingUser("");
    setShowSettings(false);
    setShowChangePass(false);
    setShowDeleteAccount(false);
    setMenu(null);
  }, [clearHistoryRequests]);

  // Notify other tabs when the browser-wide cookie changes. This message is only
  // an invalidation signal, never authentication or a bearer credential.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("nextalk-session");
    authChannel.current = channel;
    channel.onmessage = () => clearSession();
    return () => { channel.close(); authChannel.current = null; };
  }, [clearSession]);

  const notifySessionChange = () => authChannel.current?.postMessage("changed");

  const handleLogin = async () => {
    if (authBusy) return;
    setAuthNotice("");
    if (!username || !password) { setAuthError("Enter your username and password."); return; }
    setAuthBusy(true);
    setAuthError("");
    try {
      const res = await api("/login", { body: { username, password, ...(otp ? { otp } : {}) } });
      if (!res.ok) {
        setAuthError(await responseError(res, "Login failed"));
        return;
      }
      // Verify cookie acceptance before entering the app.
      const me = await api("/me");
      if (!me.ok) {
        setAuthError("Session unavailable. Check cookie and deployment settings.");
        return;
      }
      const user = await me.json();
      setUsername(user.username);
      setProfile(user);
      setIsLoggedIn(true);
      notifySessionChange();
    } catch {
      setAuthError("Unable to reach the server. Please try again.");
    } finally {
      setPassword("");
      setOtp("");
      setAuthBusy(false);
    }
  };

  const showMailResult = async (res, recipient, kind, prefix = "") => {
    const info = await readMailReceipt(res);
    if (kind === "recovery") recipient = info.emailHint || "your registered email";
    setMailCheck(info.receipt ? { receipt: info.receipt, recipient, kind, prefix } : null);
    setAuthNotice(prefix + mailStatusMessage(info.status, recipient, kind));
    if (info.receipt) {
      const status = await pollMailStatus(info.receipt);
      setAuthNotice(prefix + mailStatusMessage(status, recipient, kind));
      if (status === "sent" || status === "failed") setMailCheck(null);
    }
  };
  const checkMailResult = async () => {
    if (authBusy || !mailCheck) return;
    setAuthBusy(true);
    try {
      const status = await pollMailStatus(mailCheck.receipt, 4);
      setAuthNotice(mailCheck.prefix + mailStatusMessage(status, mailCheck.recipient, mailCheck.kind));
      if (status === "sent" || status === "failed") setMailCheck(null);
    } finally { setAuthBusy(false); }
  };

  const handleRegister = async () => {
    if (authBusy) return;
    setAuthNotice("");
    if (!config) { setAuthError("Registration settings are unavailable. Retry first."); return; }
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(username)) { setAuthError("Use 1–64 letters, digits, periods, underscores or hyphens for your username."); return; }
    if (emailAvailable && !validRegistrationEmail(email.trim())) { setAuthError("Enter a valid email address."); return; }
    if (!validNewPassword(password, minPassword)) { setAuthError(`Use at least ${minPassword} characters and no more than 1024 UTF-8 bytes.`); return; }
    if (password !== confirmPassword) { setAuthError("Passwords do not match."); return; }
    setAuthBusy(true); setAuthError("");
    try {
      const res = await api("/register", { body: { username, password, ...(emailAvailable ? { email: email.trim() } : {}) } });
      if (!res.ok) {
        setAuthError(await responseError(res, "Registration failed"));
        return;
      }
      switchAuthMode(emailAvailable ? "resend" : "login");
      if (emailAvailable) {
        await showMailResult(res, email.trim(), "verification", "Account created. ");
      } else setAuthNotice("Account created. Sign in with your username and password.");
    } catch {
      setAuthError("Unable to reach the server. Please try again.");
    } finally { setAuthBusy(false); }
  };

  const handleLogout = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const res = await api("/logout", { body: {} });
      if (!res.ok) throw new Error("Logout failed");
      clearSession();
      notifySessionChange();
    } catch {
      alert("Logout failed. Your session may still be active. Please retry.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword || authBusy) return;
    if (!window.confirm("Permanently delete your account and messages?")) return;
    setAuthBusy(true);
    try {
      const res = await api("/deleteAccount", { body: { password: deletePassword, ...(otp ? { otp } : {}) } });
      if (res.status === 401) { clearSession(); return; }
      if (!res.ok) { alert(await responseError(res, "Account deletion failed")); return; }
      clearSession();
      notifySessionChange();
    } catch {
      alert("Unable to reach the server. Check your connection.");
    } finally {
      setDeletePassword(""); setOtp("");
      setAuthBusy(false);
    }
  };

  const handleChangePassword = async () => {
    if (authBusy) return;
    if (!oldPassword || !validNewPassword(newPassword, minPassword)) {
      alert(`Enter your current password and a new password with at least ${minPassword} characters (maximum 1024 UTF-8 bytes).`);
      return;
    }
    if (newPassword !== confirmNewPassword) { alert("Passwords do not match."); return; }
    setAuthBusy(true);
    try {
      const res = await api("/changePassword", { body: { oldPassword, newPassword, ...(otp ? { otp } : {}) } });
      if (res.status === 401) { clearSession(); return; }
      if (!res.ok) { alert(await responseError(res, "Password change failed")); return; }
      clearSession();
      notifySessionChange();
      alert("Password updated. Please log in with your new password.");
    } catch {
      alert("Unable to reach the server. Check your connection.");
    } finally {
      setOldPassword("");
      setNewPassword(""); setConfirmNewPassword(""); setOtp("");
      setAuthBusy(false);
    }
  };

  const handleRecovery = async () => {
    if (authBusy) return;
    if (!username || !recoveryCode.trim()) { setAuthError("Enter your username and recovery code."); return; }
    if (!validNewPassword(recoveryPassword, minPassword)) { setAuthError(`Use at least ${minPassword} characters (maximum 1024 UTF-8 bytes).`); return; }
    if (recoveryPassword !== confirmRecoveryPassword) { setAuthError("Passwords do not match."); return; }
    setAuthBusy(true); setAuthError("");
    try {
      const res = await api("/recovery/reset", {body:{username,recoveryCode:recoveryCode.trim(),newPassword:recoveryPassword}});
      if(!res.ok) {setAuthError(await responseError(res,"Recovery failed"));return;}
      clearSession(); notifySessionChange(); alert("Password reset. Sign in and create a new recovery code; re-enable MFA if needed.");
    } catch {setAuthError("Unable to reach the server. Please try again.");}
    finally {setRecoveryCode("");setRecoveryPassword("");setConfirmRecoveryPassword("");setAuthBusy(false);}
  };

  const handleEmailRequest = async (kind) => {
    if(authBusy)return;
    setAuthNotice(""); setMailCheck(null);
    const recipient = email.trim();
    if (!username.trim() || (kind === "resend" && (!validRegistrationEmail(recipient) || !password))) {
      setAuthError(kind === "resend" ? "Enter your username, password and valid email address." : "Enter your username."); return;
    }
    setAuthBusy(true);setAuthError("");
    try {
      const res=kind==="resend" ? await api("/email/resend",{body:{username,password,email:recipient}}) : await api("/email/reset/request",{body:{username}});
      if(!res.ok){setAuthError(await responseError(res,"Email request failed"));return;}
      await showMailResult(res, recipient, kind === "resend" ? "verification" : "recovery");
    } catch {setAuthError("Unable to confirm the email request. Check your inbox before trying again.");}
    finally {setPassword("");setAuthBusy(false);}
  };
  const handleEmailLink = async () => {
    if(authBusy || !emailLink)return;
    if (emailLink.kind === "reset-email" && !validNewPassword(recoveryPassword, minPassword)) { setAuthError(`Use at least ${minPassword} characters (maximum 1024 UTF-8 bytes).`); return; }
    if (emailLink.kind === "reset-email" && recoveryPassword !== confirmRecoveryPassword) { setAuthError("Passwords do not match."); return; }
    setAuthBusy(true);setAuthError("");
    try {
      const verify=emailLink.kind==="verify-email";
      const res=await api(verify?"/email/verify":"/email/reset/confirm",{body:{token:emailLink.token,...(!verify?{newPassword:recoveryPassword}:{})}});
      if(!res.ok){setAuthError(await responseError(res,"Link could not be used"));return;}
      if(!verify){clearSession();notifySessionChange();}else if(isLoggedIn){const me=await api("/me");if(me.ok)setProfile(await me.json());}
      setEmailLink(null);alert(verify?"Email verified. You can sign in.":"Password reset. Sign in with your new password and authenticator code if enabled.");
    } catch {setAuthError("Unable to reach the server. Try again.");}
    finally {setRecoveryPassword("");setConfirmRecoveryPassword("");setAuthBusy(false);}
  };

  useEffect(() => {
    const abort = new AbortController();
    // Remove state left by older releases; do not use it as proof of login.
    try { localStorage.removeItem("user"); } catch { /* storage may be unavailable */ }
    api("/me", { signal: abort.signal }).then(async (res) => {
      if (res.ok) {
        const user = await res.json();
        if (!abort.signal.aborted) {
          setUsername(user.username);
          setProfile(user);
          setIsLoggedIn(true);
        }
      }
    }).catch(() => {
      if (!abort.signal.aborted) setAuthError("Unable to verify session. Please log in.");
    }).finally(() => {
      if (!abort.signal.aborted) setAuthLoading(false);
    });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;
    const abort = new AbortController();
    const current = generation.current;
    const load = async (path, setter) => {
      try {
        const res = await api(path, { signal: abort.signal });
        if (abort.signal.aborted || current !== generation.current) return;
        if (res.status === 401) { clearSession(); return; }
        if (!res.ok) return;
        const values = await res.json();
        if (!abort.signal.aborted && current === generation.current && snapshotGeneration.current !== current && Array.isArray(values)) {
          setter(values);
        }
      } catch { /* retries on reconnect / next login */ }
    };
    // The paged WebSocket snapshot is authoritative. Keep the legacy HTTP
    // fallback only when an older backend explicitly advertises no pagination.
    if (config && !config.pagedHistory && snapshotGeneration.current !== current) {
      load("/users", setContacts);
      load("/messages", setMessages);
    }
    const validate = async () => {
      try {
        const res = await api("/me", { signal: abort.signal });
        const invalid = res.status === 401 || (res.ok && (await res.json()).username !== username);
        if (!abort.signal.aborted && current === generation.current && invalid) clearSession();
      } catch { /* connection failure is not proof of logout */ }
    };
    const interval = setInterval(validate, 30000);
    window.addEventListener("focus", validate);
    return () => {
      abort.abort();
      clearInterval(interval);
      window.removeEventListener("focus", validate);
    };
  }, [isLoggedIn, username, clearSession, config]);

  useEffect(() => {
    setTypingUser(""); // 🔥 RESET WHEN CHAT CHANGES
  }, [activeChat]);

  useEffect(() => {
    activeChatRef.current = activeChat;
  }, [activeChat]);

  useEffect(() => {
    const closeMenu = () => setMenu(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => {
    const close = () => setShowSettings(false);

    if (showSettings) {
      window.addEventListener("click", close);
    }

    return () => window.removeEventListener("click", close);
  }, [showSettings]);
  useEffect(() => {
    if (!isLoggedIn || !activeChat || !wsRef.current || wsRef.current.readyState !== 1) return;

    const unseen = messages.filter(
      (msg) =>
        msg.sender === activeChat &&
        msg.receiver === username &&
        msg.status !== "seen" &&
        !msg.deleted,
    );

    if (unseen.length === 0) return;

    unseen.forEach((msg) => {
      wsRef.current.send(
        JSON.stringify({
          type: "seen",
          id: msg.id,
        }),
      );
    });
    setMessages((prev) =>
      prev.map((msg) =>
        msg.sender === activeChat && msg.receiver === username
          ? { ...msg, status: "seen" }
          : msg,
      ),
    );
  }, [activeChat, messages, username, isLoggedIn]);

  // Cookies accompany the browser's WebSocket upgrade. No claimed identity or token
  // is placed in the URL, subprotocol, or message payload.
  useEffect(() => {
    if (!isLoggedIn || !username) return;
    let stopped = false;
    let ws;
    let retry;
    let attempts = 0;
    const current = generation.current;
    const connect = () => {
      if (stopped || current !== generation.current) return;
      ws = new WebSocket(socketURL());
      wsRef.current = ws;
      ws.onopen = () => {
        if (stopped || current !== generation.current) return;
        attempts = 0; setConnectionState("connected");
      };
      const connectedSocket = ws;
      ws.onmessage = (event) => {
        if (stopped || current !== generation.current || wsRef.current !== connectedSocket) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === "error") { alert(data.error || "Request rejected"); return; }

        if (data.type === "chat_snapshot") {
          if (!Array.isArray(data.users) || !Array.isArray(data.messages)) return;
          snapshotGeneration.current = current;
          setContacts(data.users);
          setMessages(data.messages);
          setMessageActions(data.messageActions === true);
          clearHistoryRequests();
          setHistory(new Map(data.pagedHistory && Array.isArray(data.conversations)
            ? data.conversations.map(item => [item.peer, { ...item, loading: false }]) : []));
          setDeletedUsers([]);
          setActiveChat(peer => data.users.includes(peer) ? peer : null);
          setMenu(null);
          return;
        }

        if (data.type === "history_page") {
          const request = historyRequests.current.get(data.peer);
          if (!request || !Array.isArray(data.messages) ||
              request.before.id !== data.beforeId || request.before.time !== data.beforeTime) return;
          clearTimeout(request.timer);
          historyRequests.current.delete(data.peer);
          // Socket responses are serialized with live mutations. Never replace
          // a more recent live message/receipt with an already-cached row.
          setMessages(prev => {
            const known = new Set(prev.map(message => message.id));
            return [...data.messages.filter(message => !known.has(message.id)), ...prev];
          });
          setHistory(prev => {
            const next = new Map(prev);
            next.set(data.peer, { ...prev.get(data.peer), before: data.before, loading: false, error: false });
            return next;
          });
          return;
        }
        if (data.type === "chat_summary") {
          setHistory(prev => {
            const next = new Map(prev);
            next.set(data.peer, { ...prev.get(data.peer), unread: data.unread, last: data.last || null });
            return next;
          });
          return;
        }

        if (data.type === "delivered") {
          setMessages(prev => prev.map(msg => msg.id === data.id && msg.status === "sent"
            ? { ...msg, status: "delivered" } : msg));
          return;
        }

        if (data.type === "online_list") {
          setOnlineUsers(Array.isArray(data.users) ? data.users : []);
          return;
        }

        // 🔥 ONLINE
        if (data.type === "online") {
          setOnlineUsers((prev) => [
            ...new Set([...prev, data.user]),
          ]);
          return;
        }

        // 🔥 OFFLINE
        if (data.type === "offline") {
          setOnlineUsers((prev) =>
            prev.filter((u) => u !== data.user),
          );
          return;
        }

        // ✅ SEEN ALL
        if (data.type === "seen_all") {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.sender === data.receiver && msg.receiver === data.sender
                ? { ...msg, status: "seen" } : msg,
            ),
          );
          return;
        }

        // ✅ SINGLE SEEN
        if (data.type === "seen") {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === data.id ? { ...msg, status: "seen" } : msg,
            ),
          );
          return;
        }

        // ✅ TYPING
        if (data.type === "typing") {
          const sender = data.sender;
          const active = activeChatRef.current;
          const user = username;

          if (sender && active && sender !== user && sender === active) {
            setTypingUser(data.sender);

            clearTimeout(window.typingTimeout);

            window.typingTimeout = setTimeout(() => {
              setTypingUser("");
            }, 700);
          }
          return;
        }

        // ✅ MESSAGE
        if (data.type === "message") {
          setMessages((prev) => {
            const safePrev = Array.isArray(prev) ? prev : [];

            const exists = safePrev.find((msg) => msg.id === data.id);

            if (exists) {
              if (exists.status === data.status || exists.status === "seen" ||
                  (exists.status === "delivered" && data.status === "sent")) return prev;

              return safePrev.map((msg) =>
                msg.id === data.id ? { ...msg, status: data.status } : msg,
              );
            }

            return [...safePrev, data];
          });

          // The conversation effect sends one read receipt for newly visible messages.
          return;
        }

        if (data.type === "message_edited") {
          if (!data.id || typeof data.text !== "string" || !data.editedAt) return;
          const preview = Array.from(data.text).slice(0, 160).join("");
          setMessages(prev => prev.map(msg => {
            if (msg.id === data.id && !msg.deleted)
              return { ...msg, text: data.text, content: data.text, editedAt: data.editedAt };
            if (msg.replyTo === data.id && msg.reply)
              return { ...msg, reply: { ...msg.reply, text: preview } };
            return msg;
          }));
          return;
        }

        // ✅ DELETE FOR ALL
        if (data.type === "delete") {
          if (!data.id) return;

          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === data.id
                ? {
                    ...msg,
                    text: "This message was deleted",
                    content: "This message was deleted",
                    deleted: true, replyTo: null, reply: null, editedAt: null,
                  }
                : msg.replyTo === data.id ? { ...msg, reply: null } : msg,
            ),
          );
          return;
        }

        // ✅ DELETE FOR ME
        if (data.type === "delete_for_me") {
          if (data.user === username) {
            setMessages((prev) => prev.filter((msg) => msg.id !== data.id).map(msg => msg.replyTo === data.id ? { ...msg, reply: null } : msg));
          }
          return;
        }

        // ✅ NEW USER
        if (data.type === "new_user") {
          if (!data.user) return;
          setDeletedUsers(prev => prev.filter(user => user !== data.user));

          setContacts((prev) => {
            if (prev.includes(data.user)) return prev;
            return [...prev, data.user];
          });
          return;
        }
        if (data.type === "user_deleted") {
          const deletedUser = data.username;
          setDeletedUsers((prev) => [...prev, data.username]);

          // remove from user list
          setOnlineUsers((prev) => prev.filter((u) => u !== deletedUser));
          setContacts((prev) => prev.filter((u) => u !== deletedUser));
          setMessages((prev) => prev.filter((m) => m.sender !== deletedUser && m.receiver !== deletedUser));
          const request = historyRequests.current.get(deletedUser);
          if (request) clearTimeout(request.timer);
          historyRequests.current.delete(deletedUser);
          setHistory(prev => { const next = new Map(prev); next.delete(deletedUser); return next; });
          if (activeChatRef.current === deletedUser) setActiveChat(null);
        }
      };

      ws.onerror = () => { /* onclose handles session verification */ };
      ws.onclose = async () => {
        if (stopped || current !== generation.current) return;
        setConnectionState("reconnecting");
        clearHistoryRequests();
        setHistory(prev => new Map([...prev].map(([peer, item]) => [peer, { ...item, loading: false }])));
        setOnlineUsers([]);
        setTypingUser("");
        try {
          const res = await api("/me");
          if (stopped || current !== generation.current) return;
          const invalid = res.status === 401 || (res.ok && (await res.json()).username !== username);
          if (!stopped && current === generation.current && invalid) { clearSession(); return; }
        } catch { /* temporary network failure */ }
        if (!stopped && current === generation.current) {
          retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5)));
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearHistoryRequests();
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [username, isLoggedIn, clearSession, clearHistoryRequests]);

  const loadOlder = () => {
    const peer = activeChat;
    const before = history.get(peer)?.before;
    const ws = wsRef.current;
    if (!before || !ws || ws.readyState !== WebSocket.OPEN || historyRequests.current.has(peer)) return;
    const update = values => setHistory(prev => {
      const next = new Map(prev);
      next.set(peer, { ...prev.get(peer), ...values });
      return next;
    });
    update({ loading: true, error: false });
    const timer = setTimeout(() => {
      historyRequests.current.delete(peer);
      update({ loading: false, error: true });
    }, 10000);
    historyRequests.current.set(peer, { before, timer });
    try {
      ws.send(JSON.stringify({ type: "history_page", peer, beforeId: before.id, beforeTime: before.time }));
    } catch {
      clearTimeout(timer); historyRequests.current.delete(peer);
      update({ loading: false, error: true });
    }
  };

  // ✅ Send message via WebSocket
  const sendMessage = async () => {
    if (!text.trim() || !activeChat || !isLoggedIn || replyBusy) return;
    if (new TextEncoder().encode(text).length > 4096) {
      alert("Message is too long. Use at most 4096 UTF-8 bytes."); return;
    }

    // ✅ check connection
    if (!wsRef.current || wsRef.current.readyState !== 1) {
      alert("WebSocket not connected yet!");
      return;
    }

    if (replyId) {
      // Confirm creation through the existing authenticated send endpoint.
      // A rejected (deleted/hidden) target must not discard the user's draft.
      const parent = messages.find(msg => msg.id === replyId);
      if (!messageActions || !parent || parent.deleted ||
          !((parent.sender === username && parent.receiver === activeChat) ||
            (parent.sender === activeChat && parent.receiver === username))) {
        alert("The original message is unavailable. Cancel the reply to send a normal message.");
        return;
      }
      const current = generation.current, peer = activeChat, draft = text;
      setReplyBusy(true);
      try {
        const res = await api("/send", { body: { receiver: peer, text: draft, replyTo: replyId } });
        if (current !== generation.current) return;
        if (res.status === 401) { clearSession(); return; }
        if (!res.ok) { alert(await responseError(res, "Reply could not be sent")); return; }
        if (activeChatRef.current === peer) {
          setText(previous => previous === draft ? "" : previous);
          setReplyId(previous => previous === replyId ? null : previous);
        }
      } catch { if (current === generation.current) alert("Reply delivery could not be confirmed. Check the conversation before retrying."); }
      finally { if (current === generation.current) setReplyBusy(false); }
      return;
    }

    wsRef.current.send(
      JSON.stringify({
        type: "message",
        receiver: activeChat,
        text: text,
      }),
    );

    setText("");
  };
  if (authLoading) return <div role="status">Checking session…</div>;
  const configFeedback = !config && <p role="status">{configError ? "Registration settings could not be loaded." : "Connecting to NexTalk… This may take a moment."}
    {configError && <button type="button" className="link" onClick={() => setConfigAttempt(attempt => attempt + 1)}>Retry</button>}</p>;
  if (emailLink) return <main className="auth-page"><section className="auth-card">
    <p className="brand">NexTalk</p>
    <h2>{emailLink.kind==="verify-email" ? "Verify your email" : "Reset your password"}</h2>
    <form onSubmit={event => { event.preventDefault(); handleEmailLink(); }}>
      {emailLink.kind==="reset-email" && <>
        {configFeedback}
        <label>New password<PasswordInput placeholder="New password" autoComplete="new-password" value={recoveryPassword} disabled={authBusy} onChange={e=>setRecoveryPassword(e.target.value)} /></label>
        <label>Confirm new password<PasswordInput placeholder="Confirm new password" autoComplete="new-password" value={confirmRecoveryPassword} disabled={authBusy} onChange={e=>setConfirmRecoveryPassword(e.target.value)} /></label>
        <p className="helper">At least {minPassword} characters. A longer password is safer.</p>
      </>}
      {authError && <p role="alert">{authError}</p>}
      <button className="primary" disabled={authBusy || (emailLink.kind==="reset-email" && !config)}>{emailLink.kind==="verify-email"?"Verify email":"Reset password"}</button>
      <button type="button" disabled={authBusy} onClick={()=>{setEmailLink(null);setRecoveryPassword("");setConfirmRecoveryPassword("");setAuthError("");}}>Cancel</button>
    </form>
  </section></main>;
  if (!isLoggedIn) {
    const registering = authMode === "register";
    const recovering = authMode === "recovery";
    const resending = authMode === "resend";
    return <main className="auth-page"><section className="auth-card">
      <p className="brand">NexTalk</p>
      <h2>{recovering ? "Recover account" : registering ? "Create account" : resending ? "Resend verification" : "Login"}</h2>
      {(registering || resending || recovering) && configFeedback}
      {authNotice && <p role="status">{authNotice}</p>}
      {mailCheck && <button type="button" disabled={authBusy} onClick={checkMailResult}>Check email send status</button>}
      <form noValidate onSubmit={event => {
        event.preventDefault();
        if (registering) handleRegister();
        else if (recovering) handleRecovery();
        else if (resending) handleEmailRequest("resend");
        else handleLogin();
      }}>
        <label>Username<input placeholder="Username" autoComplete="username" value={username} disabled={authBusy} onChange={e=>setUsername(e.target.value)} /></label>
        {recovering ? <>
          {emailAvailable && <>
            <button type="button" disabled={authBusy || !username.trim()} onClick={()=>handleEmailRequest("reset")}>Send reset link</button>
            <p className="helper">We will send a reset link to your registered, verified email. Or use your saved one-time recovery code.</p>
          </>}
          <label>Recovery code<PasswordInput aria-label="Recovery code" placeholder="Recovery code" autoComplete="off" value={recoveryCode} disabled={authBusy} onChange={e=>setRecoveryCode(e.target.value)} /></label>
          <label>New password<PasswordInput aria-label="Recovery new password" placeholder="New password" autoComplete="new-password" value={recoveryPassword} disabled={authBusy} onChange={e=>setRecoveryPassword(e.target.value)} /></label>
          <label>Confirm new password<PasswordInput placeholder="Confirm new password" autoComplete="new-password" value={confirmRecoveryPassword} disabled={authBusy} onChange={e=>setConfirmRecoveryPassword(e.target.value)} /></label>
          <p className="helper">At least {minPassword} characters. Using a recovery code also disables MFA.</p>
        </> : <>
          {(registering || resending) && emailAvailable && <label>Email address<input type="email" placeholder="Email address" autoComplete="email" value={email} disabled={authBusy} onChange={e=>setEmail(e.target.value)} /></label>}
          <label>Password<PasswordInput key={authMode} placeholder="Password" autoComplete={registering?"new-password":"current-password"} value={password} disabled={authBusy} onChange={e=>setPassword(e.target.value)} /></label>
          {registering && <>
            <label>Confirm password<PasswordInput placeholder="Confirm password" autoComplete="new-password" value={confirmPassword} disabled={authBusy} onChange={e=>setConfirmPassword(e.target.value)} /></label>
            <p className="helper">At least {minPassword} characters. A longer password is safer.</p>
          </>}
          {!registering && !resending && <label>Authenticator code (if enabled)<input inputMode="numeric" placeholder="6-digit code" autoComplete="one-time-code" maxLength={6} value={otp} disabled={authBusy} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} /></label>}
        </>}
        {authError && <p role="alert">{authError}</p>}
        <button className="primary" disabled={authBusy || ((registering || resending || recovering) && !config)}>
          {authBusy ? "Please wait…" : registering ? "Register" : recovering ? "Reset password" : resending ? "Resend email verification" : "Login"}
        </button>
      </form>
      {authMode==="login" ? <>
        <button type="button" disabled={authBusy} onClick={()=>switchAuthMode("register")}>Create account</button>
        <button type="button" className="link" disabled={authBusy} onClick={()=>switchAuthMode("recovery")}>Forgot password?</button>
        {emailAvailable && <button type="button" className="link" disabled={authBusy} onClick={()=>switchAuthMode("resend")}>Resend verification</button>}
      </> : <>
        <button type="button" className="link" disabled={authBusy} onClick={()=>switchAuthMode("login")}>Back to login</button>
        {(registering || recovering) && emailAvailable && <button type="button" className="link" disabled={authBusy} onClick={()=>switchAuthMode("resend")}>Resend verification</button>}
      </>}
    </section></main>;
  }
  const selectChat = chat => {
    if (chat !== activeChat) setReplyId(null);
    setActiveChat(chat);
    setMenu(null);
    const current = generation.current;
    api("/setActiveChat", { body: { chat } })
      .then(res => { if (res.status === 401 && current === generation.current) clearSession(); })
      .catch(() => { /* chat selection is usable offline */ });
  };
  const updateDraft = value => {
    setText(value);
    if (activeChat && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "typing", receiver: activeChat }));
    }
  };
  const deleteMessage = (type, message) => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type, id: message.id }));
    setMenu(null);
  };
  const startReply = message => {
    if (!messageActions || message.deleted || replyBusy) return;
    setReplyId(message.id); setMenu(null);
  };
  const startEdit = message => {
    if (!messageActions || message.sender !== username || message.deleted) return;
    setEditTarget(message.id); setEditText(message.text || message.content || "");
    setEditError(""); setMenu(null);
  };
  const closeEdit = () => { if (!editBusy) { setEditTarget(null); setEditText(""); setEditError(""); } };
  const submitEdit = async event => {
    event.preventDefault();
    if (!editTarget || editBusy || !editText.trim()) return;
    if (new TextEncoder().encode(editText).length > 4096) { setEditError("Use at most 4096 UTF-8 bytes."); return; }
    const current = generation.current;
    setEditBusy(true); setEditError("");
    try {
      const res = await api("/messages/edit", { body: { id: editTarget, text: editText } });
      if (current !== generation.current) return;
      if (res.status === 401) { clearSession(); return; }
      if (!res.ok) { setEditError(await responseError(res, "Message could not be edited")); return; }
      setEditTarget(null); setEditText("");
    } catch { if (current === generation.current) setEditError("Could not confirm the edit. Check the conversation before retrying."); }
    finally { if (current === generation.current) setEditBusy(false); }
  };
  const closePasswordDialog = () => {
    setShowChangePass(false); setOldPassword(""); setNewPassword(""); setConfirmNewPassword(""); setOtp("");
  };
  const closeDeleteDialog = () => { setShowDeleteAccount(false); setDeletePassword(""); setOtp(""); };
  const accountAction = action => {
    if (action === "logout") handleLogout();
    else if (action === "password") { setOtp(""); setShowChangePass(true); }
    else if (action === "security") setShowSecurity(true);
    else if (action === "delete") { setOtp(""); setShowDeleteAccount(true); }
  };

  return <ChatWorkspace
    username={username} contacts={contacts} messages={Array.isArray(messages) ? messages : []}
    history={history} onLoadOlder={loadOlder}
    onlineUsers={onlineUsers} connectionState={connectionState} activeChat={activeChat}
    deletedUsers={deletedUsers} typingUser={typingUser} text={text} onText={updateDraft}
    onSend={sendMessage} onSelect={selectChat} onBack={() => { setActiveChat(null); setMenu(null); setReplyId(null); }}
    messageActions={messageActions} replyId={replyId} replyBusy={replyBusy}
    onReply={startReply} onCancelReply={() => setReplyId(null)} onEdit={startEdit}
    showSettings={showSettings} onToggleSettings={() => setShowSettings(previous => !previous)}
    onCloseSettings={() => setShowSettings(false)} onAccountAction={accountAction} authBusy={authBusy}
    menu={menu} onMenu={setMenu} onDelete={deleteMessage}>
    {editTarget && <ChatDialog title="Edit message" onClose={closeEdit} busy={editBusy}>
      <form onSubmit={submitEdit}>
        <label>Message<textarea aria-label="Edited message" value={editText} autoFocus rows={4}
          disabled={editBusy} onChange={event => setEditText(event.target.value)} /></label>
        {editError && <p role="alert">{editError}</p>}
        <div className="nt-dialog-actions">
          <button type="button" disabled={editBusy} onClick={closeEdit}>Cancel</button>
          <button type="submit" className="nt-primary" disabled={editBusy || !editText.trim()}>{editBusy ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </ChatDialog>}
    {showSecurity && <SecurityPanel profile={profile} onProfile={setProfile} onClose={() => setShowSecurity(false)}
      onReauth={() => { clearSession(); notifySessionChange(); alert("Security settings updated. Sign in again using a fresh authenticator code if enabled."); }} />}
    {showChangePass && <ChatDialog title="Change password" onClose={closePasswordDialog} busy={authBusy}>
      <form onSubmit={event => { event.preventDefault(); handleChangePassword(); }}>
        <label>Current password<PasswordInput placeholder="Old Password" autoComplete="current-password"
          value={oldPassword} disabled={authBusy} onChange={event => setOldPassword(event.target.value)}/></label>
        <label>New password<PasswordInput placeholder="New Password" autoComplete="new-password"
          value={newPassword} disabled={authBusy} onChange={event => setNewPassword(event.target.value)}/></label>
        <label>Confirm new password<PasswordInput placeholder="Confirm new password" autoComplete="new-password"
          value={confirmNewPassword} disabled={authBusy} onChange={event => setConfirmNewPassword(event.target.value)}/></label>
        <p>At least {minPassword} characters. A longer password is safer.</p>
        {profile.mfaEnabled && <label>Authenticator code<input aria-label="Password change authenticator code" placeholder="6-digit code"
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} disabled={authBusy} onChange={event => setOtp(event.target.value.replace(/\D/g, ""))}/></label>}
        <div className="nt-dialog-actions"><button type="button" disabled={authBusy} onClick={closePasswordDialog}>Cancel</button>
          <button className="nt-primary" disabled={authBusy}>Update password</button></div>
      </form>
    </ChatDialog>}
    {showDeleteAccount && <ChatDialog title="Delete account" onClose={closeDeleteDialog} busy={authBusy}>
      <p>Your account and messages will be permanently deleted. Enter your current password to continue.</p>
      <form onSubmit={event => { event.preventDefault(); handleDeleteAccount(); }}>
        <label>Current password<PasswordInput autoComplete="current-password" aria-label="Current password" value={deletePassword}
          disabled={authBusy} onChange={event => setDeletePassword(event.target.value)}/></label>
        {profile.mfaEnabled && <label>Authenticator code<input aria-label="Deletion authenticator code" placeholder="6-digit code"
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} disabled={authBusy} onChange={event => setOtp(event.target.value.replace(/\D/g, ""))}/></label>}
        <div className="nt-dialog-actions"><button type="button" disabled={authBusy} onClick={closeDeleteDialog}>Cancel</button>
          <button className="nt-destructive" disabled={authBusy || !deletePassword}>Delete my account</button></div>
      </form>
    </ChatDialog>}
  </ChatWorkspace>;
}

export default App;


