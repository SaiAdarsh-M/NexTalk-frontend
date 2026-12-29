import { useEffect, useState, useRef, useCallback } from "react";
import { api, responseError, socketURL, readMailReceipt, pollMailStatus, mailStatusMessage } from "./api";
import { useMemo } from "react";
import SecurityPanel from "./SecurityPanel.jsx";
import PasswordInput from "./PasswordInput.jsx";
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
  const [text, setText] = useState("");
  const [username, setUsername] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [typingUser, setTypingUser] = useState("");
  const [menu, setMenu] = useState(null);
  const bottomRef = useRef(null);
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
  const btnStyle = {
    width: "100%",
    padding: "10px",
    marginBottom: "8px",
    borderRadius: "10px",
    border: "none",
    background: "#334155",
    color: "white",
    cursor: "pointer",
    transition: "all 0.2s ease",
    fontSize: "14px",
  };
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
    setActiveChat(null);
    setDeletedUsers([]);
    setText("");
    setTypingUser("");
    setShowSettings(false);
    setShowChangePass(false);
    setShowDeleteAccount(false);
    setMenu(null);
  }, []);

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

  const safeMessages = useMemo(() => {
    return Array.isArray(messages) ? messages : [];
  }, [messages]);
  const getLastMessage = (user) => {
    const msgs = messages.filter(
      (m) =>
        (m.sender === user && m.receiver === username) ||
        (m.sender === username && m.receiver === user),
    );

    if (msgs.length === 0) return "";

    return msgs[msgs.length - 1].text || "Deleted";
  };
  const getLastTime = (user) => {
    const msgs = messages.filter(
      (m) =>
        (m.sender === user && m.receiver === username) ||
        (m.sender === username && m.receiver === user),
    );

    if (msgs.length === 0) return 0;

    return new Date(msgs[msgs.length - 1].time).getTime();
  };
  const getUnreadCount = (user) => {
    return messages.filter(
      (m) =>
        m.sender === user && m.receiver === username && m.status !== "seen" && !m.deleted,
    ).length;
  };

  const formatTime = (time) => {
    const date = new Date(time);

    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };
  const formatDateLabel = (time) => {
    const date = new Date(time);
    const now = new Date();

    const isToday = date.toDateString() === now.toDateString();
    const isYesterday =
      new Date(now - 86400000).toDateString() === date.toDateString();

    if (isToday) return "Today";
    if (isYesterday) return "Yesterday";

    return date.toLocaleDateString([], {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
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
    load("/users", setContacts);
    load("/messages", setMessages);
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
  }, [isLoggedIn, username, clearSession]);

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

  // ✅ Auto scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages]);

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
      ws.onmessage = (event) => {
        if (stopped || current !== generation.current) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === "error") { alert(data.error || "Request rejected"); return; }

        if (data.type === "chat_snapshot") {
          if (!Array.isArray(data.users) || !Array.isArray(data.messages)) return;
          snapshotGeneration.current = current;
          setContacts(data.users);
          setMessages(data.messages);
          setDeletedUsers([]);
          setActiveChat(peer => data.users.includes(peer) ? peer : null);
          setMenu(null);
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
                    deleted: true,
                  }
                : msg,
            ),
          );
          return;
        }

        // ✅ DELETE FOR ME
        if (data.type === "delete_for_me") {
          if (data.user === username) {
            setMessages((prev) => prev.filter((msg) => msg.id !== data.id));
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
          if (activeChatRef.current === deletedUser) setActiveChat(null);
        }
      };

      ws.onerror = () => { /* onclose handles session verification */ };
      ws.onclose = async () => {
        if (stopped || current !== generation.current) return;
        setConnectionState("reconnecting");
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
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [username, isLoggedIn, clearSession]);

  // ✅ Send message via WebSocket
  const sendMessage = () => {
    if (!text.trim() || !activeChat || !isLoggedIn) return;
    if (new TextEncoder().encode(text).length > 4096) {
      alert("Message is too long. Use at most 4096 UTF-8 bytes."); return;
    }

    // ✅ check connection
    if (!wsRef.current || wsRef.current.readyState !== 1) {
      alert("WebSocket not connected yet!");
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
  const visibleMessages = safeMessages.filter((msg) =>
    msg && activeChat && (
      (msg.sender === username && msg.receiver === activeChat) ||
      (msg.sender === activeChat && msg.receiver === username)
    )
  );


  return (
    <div className={`chat-shell${activeChat ? " chat-open" : ""}`}
      style={{
        display: "flex",
        height: "100dvh",
        background: "#0f172a",
        color: "white",
        fontFamily: "Arial",
        position: "relative",
      }}
    >
      <div className="chat-contacts"
        style={{
          width: "22%",
          maxWidth: "260px",
          minWidth: "180px",
          background: "#020617",
          borderRight: "1px solid #1e293b",

          paddingTop: "10px",
        }}
      >
        {contacts
          .filter((c) => c !== username)
          .sort((a, b) => getLastTime(b) - getLastTime(a)) // 🔥 SORTING
          .map((c) => (
            <div
              key={c}
              onClick={() => {
                setActiveChat(c);

                const current = generation.current;
                api("/setActiveChat", { body: { chat: c } })
                  .then((res) => {
                    if (res.status === 401 && current === generation.current) clearSession();
                  }).catch(() => { /* chat selection is usable offline */ });
              }}
              style={{
                padding: "12px",
                cursor: "pointer",
                background: activeChat === c ? "#1e293b" : "transparent",
                color: "white",
                transition: "all 0.2s ease",
              }}
              onMouseEnter={(e) => {
                if (activeChat !== c)
                  e.currentTarget.style.background = "#0f172a";
              }}
              onMouseLeave={(e) => {
                if (activeChat !== c)
                  e.currentTarget.style.background = "transparent";
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <span>{c}</span>

                    {isLoggedIn && onlineUsers.includes(c) && (
                      <span
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          background: "#22c55e",
                        }}
                      ></span>
                    )}
                  </div>
                  <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                    {getLastMessage(c)}
                  </div>
                </div>

                {getUnreadCount(c) > 0 && (
                  <div
                    style={{
                      background: "#22c55e",
                      color: "white",
                      borderRadius: "50%",
                      minWidth: "22px",
                      height: "22px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "12px",
                      fontWeight: "bold",
                    }}
                  >
                    {getUnreadCount(c)}
                  </div>
                )}
              </div>
            </div>
          ))}
      </div>

      <div className="chat-panel"
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          background: "#0f172a",
        }}
      >
        {/* Header */}
        <div className="chat-header"
          style={{
            background: "#1e293b",
            borderBottom: "1px solid #334155",
            color: "white",
            padding: "15px",
            fontSize: "18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button type="button" className="chat-back" aria-label="Back to contacts" onClick={() => {setActiveChat(null);setMenu(null);}}>←</button>
            {/* Avatar */}
            <div
              style={{
                width: "35px",
                height: "35px",
                borderRadius: "50%",
                background: "#2563eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginRight: "10px",
              }}
            >
              {activeChat
                ? deletedUsers.includes(activeChat)
                  ? "?"
                  : activeChat[0].toUpperCase()
                : "?"}
            </div>

            {/* Name + status */}
            <div>
              <div
                style={{
                  fontSize: "18px",
                  fontWeight: "500",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {activeChat
                  ? deletedUsers.includes(activeChat)
                    ? "Deleted Account"
                    : activeChat
                  : "Select Chat"}
              </div>

              <div style={{ fontSize: "12px", opacity: 0.7 }}>
                {connectionState !== "connected"
                  ? connectionState === "connecting" ? "Connecting…" : "Reconnecting…"
                  : onlineUsers.includes(activeChat) ? "Online" : "Offline"}
              </div>
            </div>
          </div>
        </div>

        {/* Chat Area */}
        <div className="chat-history"
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "15px",
          }}
        >
          {!activeChat ? (
            <div
              style={{
                textAlign: "center",
                marginTop: "50px",
                color: "#94a3b8",
              }}
            >
              Select a chat to start messaging
            </div>
          ) : (
            visibleMessages.map((msg, index) => {
              const currentDate = new Date(msg.time).toDateString();
              const prevDate =
                index > 0
                  ? new Date(visibleMessages[index - 1].time).toDateString()
                  : null;

              const showDate = currentDate !== prevDate;

              return (
                <div key={msg.id || index}>
                  {/* 📅 DATE SEPARATOR */}
                  {showDate && (
                    <div
                      style={{
                        textAlign: "center",
                        margin: "8px 0",
                        opacity: 0.8,
                      }}
                    >
                      <span
                        style={{
                          background: "#1e293b",
                          padding: "5px 12px",
                          borderRadius: "999px",
                          fontSize: "12px",
                          color: "#94a3b8",
                        }}
                      >
                        {formatDateLabel(msg.time)}
                      </span>
                    </div>
                  )}

                  {/* 💬 MESSAGE ROW */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent:
                        msg.sender === username ? "flex-end" : "flex-start",
                      marginBottom: "6px",
                      alignItems: "flex-end",
                      gap: "8px",
                    }}
                  >
                    {/* 👤 Avatar */}
                    {msg.sender !== username && (
                      <div
                        style={{
                          width: "32px",
                          height: "32px",
                          borderRadius: "50%",
                          background: "#475569",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "white",
                          fontSize: "12px",
                        }}
                      >
                        {msg.sender[0].toUpperCase()}
                      </div>
                    )}

                    {/* 💬 Message Bubble */}
                    <div
                      className="chat-bubble"
                      onContextMenu={(e) => {
                        e.preventDefault();

                        setMenu({
                          x: e.clientX,
                          y: e.clientY,
                          msg,
                        });
                      }}
                      // 🔥 ADD THESE HERE
                      onMouseEnter={(e) => {
                        if (msg.sender === username)
                          e.currentTarget.style.background = "#1d4ed8";
                      }}
                      onMouseLeave={(e) => {
                        if (msg.sender === username)
                          e.currentTarget.style.background = "#2563eb";
                      }}
                      style={{
                        maxWidth: "60%",
                        padding: "12px 14px",
                        borderRadius: "18px",
                        background:
                          msg.sender === username ? "#2563eb" : "#334155",
                        color: "white",
                        boxShadow: "0 -2px 10px rgba(0,0,0,0.2)",
                        animation: "fadeIn 0.2s ease",
                      }}
                    >
                      {/* Sender */}
                      <div style={{ fontSize: "12px", color: "#cbd5f5" }}>
                        {msg.sender}
                      </div>

                      {/* Message */}
                      <div
                        style={{
                          fontStyle: msg.deleted ? "italic" : "normal",
                          opacity: msg.deleted ? 0.6 : 1,
                        }}
                      >
                        {msg.text || msg.content}
                      </div>

                      {/* ⏰ TIME */}
                      <div
                        style={{
                          fontSize: "10px",
                          color: "#94a3b8",
                          textAlign: "right",
                          marginTop: "5px",
                        }}
                      >
                        {formatTime(msg.time)}
                      </div>

                      {/* ✅ SEEN TICKS */}
                      {msg.sender === username && (
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            gap: "2px",
                            marginTop: "2px",
                            fontSize: "10px",
                          }}
                        >
                          {/* SENT */}
                          {msg.status === "sent" && (
                            <span aria-label="Sent" title="Sent"
                              style={{
                                opacity: 0.4,
                                color: "#cbd5f5",
                                transition: "all 0.3s ease",
                              }}
                            >
                              ✓
                            </span>
                          )}

                          {/* DELIVERED */}
                          {msg.status === "delivered" && (
                            <span aria-label="Delivered" title="Delivered"
                              style={{
                                color: "#94a3b8",
                                opacity: 0.6,
                                transition: "all 0.3s ease",
                              }}
                            >
                              ✓✓
                            </span>
                          )}

                          {/* SEEN (GLOW + POP 🔥) */}
                          {msg.status === "seen" && (
                            <span aria-label="Seen" title="Seen"
                              key={msg.id + msg.status}
                              style={{
                                color: "#38bdf8",
                                textShadow: "0 0 6px #38bdf8, 0 0 12px #38bdf8",
                                transform: "scale(1.25)",
                                animation: "pop 0.35s ease",
                                display: "inline-block",
                                fontWeight: "bold",
                              }}
                            >
                              ✓✓
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef}></div>
        </div>

        {/* 🔴 SETTINGS BUTTON */}
        <div className="chat-profile-button"
          onClick={(e) => {
            e.stopPropagation();
            setShowSettings((prev) => !prev);
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.transform = "scale(1.08)")
          }
          onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
          style={{
            position: "absolute",
            bottom: "20px",
            left: "20px",
            width: "55px",
            height: "55px",
            borderRadius: "50%",
            background: "#2563eb",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: "bold",
            cursor: "pointer",
            fontSize: "18px",
            boxShadow: "0 4px 15px rgba(37, 99, 235, 0.4)",
            transition: "0.2s", // 🔥 ADD THIS
          }}
        >
          {username?.charAt(0).toUpperCase()}
        </div>

        {/* 🔴 SETTINGS POPUP */}
        {showSettings && (
          <>
            {/* 🔥 STEP 5: Background overlay */}
            <div
              onClick={() => setShowSettings(false)}
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                backdropFilter: "blur(2px)", // 🔥 BLUR
                background: "rgba(0,0,0,0.08)", // light tint
                zIndex: 50,
              }}
            />

            {/* ✅ Your existing popup */}
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "absolute",
                bottom: "100px",
                left: "20px",
                width: "200px",
                background: "#1e293b",
                borderRadius: "14px",
                padding: "12px",
                boxShadow: "0 12px 35px rgba(0,0,0,0.7)",
                border: "1px solid rgba(255,255,255,0.05)",
                zIndex: 100,
                animation: "popupIn 0.25s ease",
                transformOrigin: "bottom left",
              }}
            >
              <button
                style={btnStyle}
                onMouseEnter={(e) => {
                  e.target.style.background = "#475569";
                  e.target.style.transform = "scale(1.03)";
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = "#334155";
                  e.target.style.transform = "scale(1)";
                }}
                onClick={handleLogout}
              >
                Logout
              </button>

              <button
                style={btnStyle}
                onMouseEnter={(e) => {
                  e.target.style.background = "#475569"; // hover color
                  e.target.style.transform = "scale(1.03)";
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = "#334155"; // default color
                  e.target.style.transform = "scale(1)";
                }}
                onClick={() => {
                  setShowSettings(false); // 🔥 close settings

                  setShowChangePass(true); // 🔥 open popup
                }}
              >
                Change Password
              </button>

              <button style={btnStyle} onClick={()=>{setShowSettings(false);setShowSecurity(true);}}>Account security</button>
              <button
                style={{ ...btnStyle, background: "#dc2626" }}
                onMouseEnter={(e) => {
                  e.target.style.background = "#b91c1c";
                  e.target.style.transform = "scale(1.03)";
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = "#dc2626";
                  e.target.style.transform = "scale(1)";
                }}
                onClick={() => { setShowSettings(false); setShowDeleteAccount(true); }}
              >
                Delete Account
              </button>
            </div>
          </>
        )}
        {showSecurity && <SecurityPanel profile={profile} onProfile={setProfile} onClose={()=>setShowSecurity(false)} onReauth={()=>{clearSession();notifySessionChange();alert("Security settings updated. Sign in again using a fresh authenticator code if enabled.");}} />}
        {showChangePass && (
          <>
            {/* 🔹 Overlay */}
            <div
              onClick={() => { setShowChangePass(false); setOldPassword(""); setNewPassword(""); setConfirmNewPassword(""); }}
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                width: "100%",
                height: "100%",
                background: "rgba(0,0,0,0.4)",
                zIndex: 150,
              }}
            />

            {/* 🔹 Popup */}
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "absolute",
                bottom: "180px",
                left: "20px",
                width: "230px",
                background: "#1e293b",
                padding: "15px",
                borderRadius: "12px",
                boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
                zIndex: 200,
              }}
            >
              <h4 style={{ marginBottom: "10px" }}>Change Password</h4>

              <PasswordInput
                placeholder="Old Password"
                autoComplete="current-password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                style={{
                  width: "100%",
                  marginBottom: "8px",
                }}
              />

              <PasswordInput
                placeholder="New Password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{
                  width: "100%",
                  marginBottom: "10px",
                }}
              />

              <PasswordInput placeholder="Confirm new password" autoComplete="new-password" value={confirmNewPassword}
                onChange={e=>setConfirmNewPassword(e.target.value)} style={{ width: "100%", marginBottom: 10 }} />
              <p style={{fontSize:12}}>At least {minPassword} characters.</p>
              {profile.mfaEnabled && <input aria-label="Password change authenticator code" placeholder="6-digit authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} />}
              <button style={btnStyle} disabled={authBusy} onClick={handleChangePassword}>
                Update Password
              </button>
            </div>
          </>
        )}
        {showDeleteAccount && (
          <div role="dialog" aria-modal="true" aria-label="Delete account"
            style={{ position: "fixed", inset: 0, zIndex: 200, background: "#0008",
              display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ background: "#1e293b", padding: 20, borderRadius: 12, width: 280 }}>
              <h4>Delete account permanently?</h4>
              <p>Enter your current password. Your account and messages will be deleted.</p>
              <PasswordInput autoComplete="current-password" aria-label="Current password"
                value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)}
                style={{ width: "100%", marginBottom: 12 }} />
              {profile.mfaEnabled && <input aria-label="Deletion authenticator code" placeholder="6-digit authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} />}
              <button style={{ ...btnStyle, background: "#dc2626" }} disabled={authBusy || !deletePassword}
                onClick={handleDeleteAccount}>Delete my account</button>
              <button style={btnStyle} disabled={authBusy} onClick={() => {
                setDeletePassword(""); setShowDeleteAccount(false);
              }}>Cancel</button>
            </div>
          </div>
        )}
        {typingUser && typingUser === activeChat && (
          <div
            style={{
              padding: "10px 15px",
              fontSize: "13px",
              color: "#94a3b8",
              fontStyle: "italic",
            }}
          >
            {typingUser} is typing...
          </div>
        )}
        {/* Input Area */}
        <div className="chat-composer"
          style={{
            display: "flex",
            background: "#1e293b",
            borderRadius: "30px",
            margin: "10px",
            boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
            padding: "12px 16px",
          }}
        >
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);

              if (!activeChat) return;

              // ✅ SEND TYPING EVENT HERE
              if (
                wsRef.current &&
                wsRef.current.readyState === WebSocket.OPEN
              ) {
                wsRef.current.send(
                  JSON.stringify({
                    type: "typing",
                    receiver: activeChat, // ✅ MUST
                  }),
                );
              }
            }}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); } }}
            disabled={!activeChat}
            placeholder="Type a message"
            style={{
              flex: 1,
              padding: "10px",
              borderRadius: "20px",
              background: "linear-gradient(180deg, #0f172a 0%, #020617 100%)",
              color: "white",
              border: "1px solid #334155",
              outline: "none",
            }}
          />
          <button aria-label="Send message" disabled={!activeChat || !text.trim()}
            onClick={sendMessage}
            style={{
              marginLeft: "10px",
              padding: "10px 15px",
              borderRadius: "50%",
              border: "none",
              background: "#2563eb",
              color: "white",
              cursor: "pointer",
              width: "45px",
              height: "45px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ➤
          </button>
        </div>
        {menu && (
          <div
            style={{
              position: "fixed",
              top: Math.min(menu.y, window.innerHeight - 100),
              left: Math.min(menu.x, window.innerWidth - 180),
              background: "#1e293b",
              padding: "8px",
              borderRadius: "10px",
              boxShadow: "0 4px 15px rgba(0,0,0,0.4)",
              zIndex: 1000,
              minWidth: "160px",
            }}
          >
            {/* ✅ ALWAYS SHOW */}
            <div
              style={{
                padding: "8px 12px",
                cursor: "pointer",
                borderRadius: "6px",
                transition: "background 0.2s",
              }}
              onMouseEnter={(e) => (e.target.style.background = "#334155")}
              onMouseLeave={(e) => (e.target.style.background = "transparent")}
              onClick={() => {
                if (wsRef.current?.readyState !== WebSocket.OPEN) return;
                wsRef.current.send(
                  JSON.stringify({
                    type: "delete_for_me",
                    id: menu.msg.id,
                  }),
                );
                setMenu(null);
              }}
            >
              Delete for me
            </div>

            {/* ✅ ONLY IF OWNER */}
            {menu.msg.sender === username && !menu.msg.deleted && (
              <div
                style={{
                  padding: "8px 12px",
                  cursor: "pointer",
                  borderRadius: "6px",
                  transition: "background 0.2s",
                }}
                onMouseEnter={(e) => (e.target.style.background = "#334155")}
                onMouseLeave={(e) =>
                  (e.target.style.background = "transparent")
                }
                onClick={() => {
                  if (wsRef.current?.readyState !== WebSocket.OPEN) return;
                  wsRef.current.send(
                    JSON.stringify({
                      type: "delete_for_everyone",
                      id: menu.msg.id,
                    }),
                  );
                  setMenu(null);
                }}
              >
                Delete for everyone
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
