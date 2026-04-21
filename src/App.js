import { useEffect, useState, useRef } from "react";
import { useMemo } from "react";

function App() {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [username, setUsername] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [typingUser, setTypingUser] = useState("");
  const [menu, setMenu] = useState(null);
  const bottomRef = useRef(null);
  const wsRef = useRef(null); // ✅ WebSocket reference
  const messagesRef = useRef([]);
  const [contacts, setContacts] = useState([]);

  const activeChatRef = useRef(null);
  const [activeChat, setActiveChat] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [password, setPassword] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [deletedUsers, setDeletedUsers] = useState([]);
  const [showChangePass, setShowChangePass] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const BASE_URL = process.env.REACT_APP_API_URL;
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
  const handleLogin = async () => {
    const res = await fetch(`${BASE_URL}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
        password,
      }),
    });

    if (res.status === 200) {
      localStorage.setItem("user", username);
      setIsLoggedIn(true);
      setTimeout(() => {
        if (wsRef.current && wsRef.current.readyState === 1) {
          wsRef.current.send(
            JSON.stringify({
              type: "join",
              user: username,
            }),
          );
        }
      }, 300);
    } else {
      alert("Invalid username or password");
    }
  };

  const handleRegister = async () => {
    await fetch(`${BASE_URL}/register`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
        password,
      }),
    });

    alert("Registered! Now login.");
  };
  const handleLogout = () => {
    localStorage.removeItem("user");

    setIsLoggedIn(false);
    setUsername("");

    setOnlineUsers([]); // 🔥 ADD THIS (VERY IMPORTANT)
    setActiveChat(null); // optional but clean
  };
  const handleDeleteAccount = async () => {
    if (!username) return;

    const confirmDelete = window.confirm("Delete account permanently?");
    if (!confirmDelete) return;

    await fetch(`${BASE_URL}/deleteAccount`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
      }),
    });

    // 🔥 cleanup frontend
    localStorage.removeItem("user");
    setIsLoggedIn(false);
    setUsername("");
    setOnlineUsers([]);
    setMessages([]);
    setActiveChat(null);

    // 🔥 close websocket
    if (wsRef.current) {
      wsRef.current.close();
    }
  };
  const handleChangePassword = async () => {
    if (!oldPassword || !newPassword) {
      alert("Fill all fields");

      return;
    }
    const res = await fetch(`${BASE_URL}/changePassword`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
        oldPassword,
        newPassword,
      }),
    });

    if (res.status === 200) {
      alert("Password updated successfully");
      setShowChangePass(false);
      setOldPassword("");
      setNewPassword("");
    } else {
      alert("Wrong old password");
    }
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
        m.sender === user && m.receiver === username && m.status !== "seen",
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
    const savedUser = localStorage.getItem("user");

    if (savedUser) {
      setUsername(savedUser);
      setIsLoggedIn(true);
    }
  }, []);

  useEffect(() => {
    fetch(`${BASE_URL}/users`)
      .then((res) => res.json())
      .then((data) => setContacts(data || []));
    // eslint-disable-next-line
  }, []);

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
    messagesRef.current = messages;
  }, [messages]);
  // ✅ Auto scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ✅ Load old messages from DB (only once)
  useEffect(() => {
    fetch(`${BASE_URL}/messages`)
      .then((res) => res.json())
      .then((data) => setMessages(data || []));
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    const close = () => setShowSettings(false);

    if (showSettings) {
      window.addEventListener("click", close);
    }

    return () => window.removeEventListener("click", close);
  }, [showSettings]);
  useEffect(() => {
    if (!activeChat || !wsRef.current || wsRef.current.readyState !== 1) return;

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
          sender: username,
          receiver: activeChat,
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
  }, [activeChat, messages, username]);

  // ✅ WebSocket connection
  useEffect(() => {
    if (!username) return;

    const WS_URL = BASE_URL.startsWith("https")
      ? BASE_URL.replace("https", "wss")
      : BASE_URL.replace("http", "ws");

    const ws = new WebSocket(`${WS_URL}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("✅ WebSocket Connected");

      // ✅ SEND JOIN (ONLY HERE)
      ws.send(
        JSON.stringify({
          type: "join",
          user: username,
        }),
      );
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      console.log("📩 Received:", data);

      if (data.type === "online_list") {
        setOnlineUsers(data.users.map((u) => u.toLowerCase()));
        return;
      }

      // 🔥 ONLINE
      if (data.type === "online") {
        setOnlineUsers((prev) => [
          ...new Set([...prev, data.user?.toLowerCase()]),
        ]);
        return;
      }

      // 🔥 OFFLINE
      if (data.type === "offline") {
        setOnlineUsers((prev) =>
          prev.filter((u) => u !== data.user?.toLowerCase()),
        );
        return;
      }

      // ✅ SEEN ALL
      if (data.type === "seen_all") {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.sender === username ? { ...msg, status: "seen" } : msg,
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
        const sender = data.sender?.trim().toLowerCase();
        const active = activeChatRef.current?.trim().toLowerCase();
        const user = username?.trim().toLowerCase();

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
            if (exists.status === data.status) return prev;

            return safePrev.map((msg) =>
              msg.id === data.id ? { ...msg, status: data.status } : msg,
            );
          }

          return [...safePrev, data];
        });

        // ✅ SEND SEEN BACK
        if (
          data.sender !== username &&
          data.status === "delivered" &&
          wsRef.current?.readyState === WebSocket.OPEN
        ) {
          wsRef.current.send(
            JSON.stringify({
              type: "seen",
              id: data.id,
              sender: username,
              receiver: data.sender,
            }),
          );
        }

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
        setOnlineUsers((prev) =>
          prev.map((u) => (u === deletedUser ? "Deleted Account" : u)),
        );
        // clear chat if currently open
        if (activeChat === deletedUser) {
          setMessages([]);
          setActiveChat(null);
        }
      }
    };

    ws.onerror = (err) => {
      console.log("❌ WebSocket Error:", err);
    };

    ws.onclose = () => {
      console.log("⚠️ WebSocket Closed");
    };

    // ✅ CLEANUP
    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
    // eslint-disable-next-line
  }, [username]);

  // ✅ Send message via WebSocket
  const sendMessage = () => {
    if (!text) return;

    // ✅ check connection
    if (!wsRef.current || wsRef.current.readyState !== 1) {
      alert("WebSocket not connected yet!");
      return;
    }

    wsRef.current.send(
      JSON.stringify({
        type: "message",
        id: Date.now().toString(),
        sender: username,
        receiver: activeChat,
        text: text,
        time: new Date().toISOString(), // ✅ FIXED
      }),
    );

    setText("");
  };
  if (!isLoggedIn) {
    return (
      <div
        style={{
          height: "100vh",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          background: "#0f172a",
          color: "white",
          flexDirection: "column",
          gap: "10px",
        }}
      >
        <h2>Login</h2>

        <input
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          style={{ padding: "10px", borderRadius: "6px" }}
        />

        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ padding: "10px", borderRadius: "6px" }}
        />

        <button onClick={handleLogin}>Login</button>
        <button onClick={handleRegister}>Register</button>
      </div>
    );
  }
  const visibleMessages = safeMessages.filter((msg) => {
    if (!msg) return false;

    if (msg.deleted_for && msg.deleted_for.includes(username)) {
      return false;
    }

    const sender = msg.sender?.toLowerCase();
    const receiver = msg.receiver?.toLowerCase();
    const user = username?.toLowerCase();
    const active = activeChat?.toLowerCase();

    if (!sender || !receiver || !user) return false;

    // 👉 if no chat selected → show nothing OR all (choose behavior)
    if (!active) return true; // or return false if you want blank screen

    return (
      (sender === user && receiver === active) ||
      (sender === active && receiver === user)
    );
  });

  // // console.log("VISIBLE:", visibleMessages);

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        background: "#0f172a",
        color: "white",
        fontFamily: "Arial",
        position: "relative",
      }}
    >
      <div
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

                fetch(`${BASE_URL}/setActiveChat`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    user: username,
                    chat: c,
                  }),
                });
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

                    {isLoggedIn && onlineUsers.includes(c.toLowerCase()) && (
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

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          background: "#0f172a",
        }}
      >
        {/* Header */}
        <div
          style={{
            background: "#1e293b",
            borderBottom: "1px solid #334155",
            color: "white",
            padding: "15px",
            fontSize: "18px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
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
                {onlineUsers.includes(activeChat?.toLowerCase())
                  ? "Online"
                  : "Offline"}
              </div>
            </div>
          </div>
        </div>

        {/* Chat Area */}
        <div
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
                            <span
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
                            <span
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
                            <span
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
        <div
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
                onClick={handleDeleteAccount}
              >
                Delete Account
              </button>
            </div>
          </>
        )}
        {showChangePass && (
          <>
            {/* 🔹 Overlay */}
            <div
              onClick={() => setShowChangePass(false)}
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

              <input
                type="password"
                placeholder="Old Password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px",
                  marginBottom: "8px",
                  borderRadius: "6px",
                  border: "none",
                }}
              />

              <input
                type="password"
                placeholder="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px",
                  marginBottom: "10px",
                  borderRadius: "6px",
                  border: "none",
                }}
              />

              <button style={btnStyle} onClick={handleChangePassword}>
                Update Password
              </button>
            </div>
          </>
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
        <div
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
                    sender: username,
                    receiver: activeChat, // ✅ MUST
                  }),
                );
              }
            }}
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
          <button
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
                wsRef.current.send(
                  JSON.stringify({
                    type: "delete_for_me",
                    id: menu.msg.id,
                    user: username,
                  }),
                );
                setMenu(null);
              }}
            >
              Delete for me
            </div>

            {/* ✅ ONLY IF OWNER */}
            {menu.msg.sender === username && (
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
                  wsRef.current.send(
                    JSON.stringify({
                      type: "delete_for_everyone",
                      id: menu.msg.id,
                      user: username,
                      receiver:
                        menu.msg.receiver === username
                          ? menu.msg.sender
                          : menu.msg.receiver,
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
