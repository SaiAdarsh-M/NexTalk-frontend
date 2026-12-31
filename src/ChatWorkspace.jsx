import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

const paths = {
  search: <><circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4 4"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
  moon: <path d="M20.5 14.4A9 9 0 0 1 9.6 3.5 9 9 0 1 0 20.5 14.4Z"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  back: <path d="m15 5-7 7 7 7M8 12h13"/>,
  send: <><path d="m3 3 18 9-18 9 4-9-4-9Z"/><path d="M7 12h14"/></>,
  chat: <path d="M20 11.5a7.5 7.5 0 0 1-8 7.5c-1.1 0-2.1-.2-3-.6L4 20l1.4-4.6A7.2 7.2 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z"/>,
  shield: <><path d="M12 3 5 6v5c0 4.5 3 7.5 7 10 4-2.5 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></>,
  logout: <><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6m3-12 4 4-4 4m-5-4h9"/></>,
  reply: <><path d="m9 10-5 5 5 5M4 15h9a6 6 0 0 0 6-6V5"/></>,
  edit: <><path d="m14 5 5 5M4 20l4-1 12-12-4-4L4 15Z"/></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></>,
  check: <path d="m5 12 4 4 10-10"/>,
  checks: <><path d="m2 12 4 4L16 6M12 16 22 6"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
};

export function ChatIcon({ name, size = 20 }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function readTheme() {
  try { return localStorage.getItem("nextalk-theme") === "light" ? "light" : "dark"; }
  catch { return "dark"; }
}

function Avatar({ name, online, size = "normal" }) {
  const colors = ["blue", "sage", "amber", "violet", "rose"];
  const safeName = name || "?";
  const initial = Array.from(safeName)[0].toUpperCase();
  const index = Array.from(safeName).reduce((sum, char) => sum + char.codePointAt(0), 0) % colors.length;
  return <span aria-hidden="true" className={`nt-avatar nt-avatar--${colors[index]} nt-avatar--${size}`}>
    {initial}{online && <span className="nt-avatar-dot" />}
  </span>;
}

function Brand() {
  return <div className="nt-brand">
    <span className="nt-brand-mark" aria-hidden="true">N</span>
    <span>NexTalk</span>
  </div>;
}

function timeLabel(value, compact = false) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  if (compact && date.toDateString() !== new Date().toDateString()) {
    return date.toLocaleDateString([], { day: "numeric", month: "short" });
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function dateLabel(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function Receipt({ status }) {
  const label = { sent: "Sent", delivered: "Delivered", seen: "Seen" }[status];
  if (!label) return null;
  return <span aria-label={label} title={label} className={`nt-receipt nt-receipt--${status}`}>
    <ChatIcon name={status === "sent" ? "check" : "checks"} size={15}/>
  </span>;
}

// Presentational layer only: the App owns authentication, all network requests,
// WebSocket events, chat selection and message mutations.
export default function ChatWorkspace({
  username, contacts, messages, onlineUsers, connectionState, activeChat, history, onLoadOlder,
  deletedUsers, typingUser, text, onText, onSend, onSelect, onBack,
  showSettings, onToggleSettings, onCloseSettings, onAccountAction, authBusy,
  menu, onMenu, onDelete, messageActions, replyId, replyBusy, onReply, onCancelReply, onEdit, children,
}) {
  const [theme, setTheme] = useState(readTheme);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const searchRef = useRef(null);
  const composerRef = useRef(null);
  const historyRef = useRef(null);
  const shouldFollow = useRef(true);
  const prependAnchor = useRef(null);
  const lastContactRef = useRef(null);
  const backRef = useRef(null);
  const accountRef = useRef(null);
  const accountMenuRef = useRef(null);
  const messageTriggerRef = useRef(null);
  const messageMenuRef = useRef(null);

  const connected = connectionState === "connected";
  const connectionLabel = connected ? "Connected" : connectionState === "connecting" ? "Connecting…" : "Reconnecting…";
  const online = useMemo(() => new Set(connected ? onlineUsers : []), [connected, onlineUsers]);
  const conversationIndex = useMemo(() => {
    const index = new Map();
    for (const message of messages) {
      if (!message) continue;
      const peer = message.sender === username ? message.receiver : message.receiver === username ? message.sender : null;
      if (!peer || peer === username) continue;
      let entry = index.get(peer);
      if (!entry) { entry = { messages: [], unread: 0, last: null, lastTime: 0 }; index.set(peer, entry); }
      entry.messages.push(message);
      entry.last = message;
      entry.lastTime = new Date(message.time).getTime() || 0;
      if (message.sender === peer && message.status !== "seen" && !message.deleted) entry.unread++;
    }
    // Server summaries include unread messages not yet loaded and an accurate
    // preview even if all cached rows have been deleted for me.
    for (const [peer, summary] of history) {
      const entry = index.get(peer) || { messages: [], unread: 0, last: null, lastTime: 0 };
      entry.unread = summary.unread ?? entry.unread;
      entry.last = summary.last ?? null;
      entry.lastTime = new Date(entry.last?.time).getTime() || 0;
      index.set(peer, entry);
    }
    return index;
  }, [messages, username, history]);
  const people = useMemo(() => [...new Set(contacts)].filter(name => typeof name === "string" && name !== username)
    .map(name => ({ name, ...conversationIndex.get(name) }))
    .sort((a, b) => (b.lastTime || 0) - (a.lastTime || 0) || a.name.localeCompare(b.name)), [contacts, username, conversationIndex]);
  const unreadChats = people.filter(person => person.unread > 0).length;
  const shown = people.filter(person => person.name.toLowerCase().includes(query.trim().toLowerCase())
    && (filter === "all" || (filter === "unread" && person.unread > 0) || (filter === "online" && online.has(person.name))));
  const visibleMessages = conversationIndex.get(activeChat)?.messages || [];
  const activeHistory = history.get(activeChat);
  const activeName = deletedUsers.includes(activeChat) ? "Deleted Account" : activeChat;
  const replyTarget = replyId && visibleMessages.find(message => message.id === replyId && !message.deleted);
  const selectedMenuMessage = menu && visibleMessages.find(message => message.id === menu.msg.id);

  useEffect(() => {
    try { localStorage.setItem("nextalk-theme", theme); } catch { /* non-sensitive preference only */ }
  }, [theme]);
  useEffect(() => {
    shouldFollow.current = true;
    prependAnchor.current = null;
    if (historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [activeChat]);
  useLayoutEffect(() => {
    const anchor = prependAnchor.current;
    const element = historyRef.current;
    if (anchor && anchor.peer === activeChat && !activeHistory?.loading) {
      const target = [...(element?.querySelectorAll("[data-message-id]") || [])].find(node => node.dataset.messageId === anchor.id);
      if (target) element.scrollTop += target.getBoundingClientRect().top - anchor.top;
      prependAnchor.current = null;
      return;
    }
    if (shouldFollow.current && element) element.scrollTop = element.scrollHeight;
  }, [messages, activeChat, activeHistory?.loading]);
  const loadOlder = () => {
    const element = historyRef.current;
    const target = [...(element?.querySelectorAll("[data-message-id]") || [])].find(node => node.getBoundingClientRect().bottom >= element.getBoundingClientRect().top);
    prependAnchor.current = target ? { peer: activeChat, id: target.dataset.messageId, top: target.getBoundingClientRect().top } : null;
    shouldFollow.current = false;
    onLoadOlder();
  };
  useEffect(() => {
    if (showSettings) accountMenuRef.current?.querySelector("button")?.focus();
  }, [showSettings]);
  useEffect(() => {
    if (selectedMenuMessage) messageMenuRef.current?.querySelector("button")?.focus();
  }, [menu]); // Focus only when a menu opens, not on incoming receipt updates.

  const select = (name, event) => {
    lastContactRef.current = event.currentTarget;
    onSelect(name);
    if (window.matchMedia?.("(max-width: 720px)").matches) requestAnimationFrame(() => backRef.current?.focus());
  };
  const back = () => {
    onBack();
    if (window.matchMedia?.("(max-width: 720px)").matches) requestAnimationFrame(() => {
      if (lastContactRef.current?.isConnected) lastContactRef.current.focus();
      else searchRef.current?.focus();
    });
  };
  const openOptions = (event, msg, context = false) => {
    event.preventDefault();
    event.stopPropagation();
    messageTriggerRef.current = context ? event.currentTarget.querySelector(".nt-message-options") : event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    onMenu({ msg, x: context ? event.clientX : rect.right, y: context ? event.clientY : rect.bottom });
  };
  const closeOnEscape = event => {
    if (event.key !== "Escape") return;
    if (menu) { event.stopPropagation(); onMenu(null); messageTriggerRef.current?.focus(); }
    else if (showSettings) { event.stopPropagation(); onCloseSettings(); accountRef.current?.focus(); }
  };
  const accountAction = action => {
    onCloseSettings();
    onAccountAction(action);
    accountRef.current?.focus();
  };

  return (
    <div className={`chat-shell nt-theme${activeChat ? " chat-open" : ""}`} data-theme={theme} onKeyDown={closeOnEscape}>
      <aside className="chat-contacts" aria-label="Conversations">
        <div className="nt-sidebar-top">
          <div className="nt-sidebar-brand">
            <Brand/>
            <button className="nt-icon-button nt-theme-toggle" type="button"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Light theme" : "Dark theme"}
              onClick={() => setTheme(previous => previous === "dark" ? "light" : "dark")}>
              <ChatIcon name={theme === "dark" ? "sun" : "moon"} size={19}/>
            </button>
          </div>
          <div className="nt-sidebar-heading">
            <h1>Chats</h1>
            <span className={`nt-network-dot${connected ? " is-connected" : ""}`}
              role="img" aria-label={`Connection: ${connectionState}`} title={connectionLabel}/>
          </div>
          <div className="nt-search">
            <ChatIcon name="search" size={19}/>
            <input ref={searchRef} type="search" aria-label="Search contacts" placeholder="Search contacts" autoComplete="off"
              value={query} onChange={event => setQuery(event.target.value)}/>
            {query && <button type="button" className="nt-icon-button nt-search-clear" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><ChatIcon name="close" size={15}/></button>}
          </div>
          <div className="nt-filters" role="group" aria-label="Filter conversations">
            {[["all", "All"], ["unread", "Unread"], ["online", "Online"]].map(([value, label]) => (
              <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)} className="nt-filter">
                {label}{value === "unread" && unreadChats > 0 && <span className="nt-filter-count">{unreadChats}</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="nt-contact-list">
          {shown.length === 0 && <div className="nt-list-empty">
            {people.length === 0 ? "No contacts yet." : query.trim() ? "No matching contacts." : filter === "unread" ? "You're all caught up." : "No contacts online."}
            {(query || filter !== "all") && <button className="nt-text-button" type="button" onClick={() => { setQuery(""); setFilter("all"); }}>Show all contacts</button>}
          </div>}
          {shown.map(person => (
            <button key={person.name} type="button" className="nt-contact"
              aria-label={`Chat with ${person.name}${person.unread ? `, ${person.unread} unread` : ""}`}
              aria-current={activeChat === person.name ? "true" : undefined}
              onClick={event => select(person.name, event)}>
              <Avatar name={person.name} online={online.has(person.name)}/>
              <span className="nt-contact-body">
                <span className="nt-contact-name">{person.name}</span>
                <span className="nt-contact-preview">{person.last ? (person.last.deleted ? "Message deleted" : person.last.text || person.last.content || "") : "Start a conversation"}</span>
              </span>
              <span className="nt-contact-meta">
                {person.last && <time dateTime={person.last.time}>{timeLabel(person.last.time, true)}</time>}
                {person.unread > 0 && <span className="nt-unread" title={`${person.unread} unread messages`}>{person.unread > 99 ? "99+" : person.unread}</span>}
              </span>
            </button>
          ))}
        </div>

        <div className="nt-account" onClick={event => event.stopPropagation()}>
          {showSettings && <div ref={accountMenuRef} className="nt-account-menu" aria-label="Account actions">
            <div className="nt-menu-heading">Account</div>
            <button type="button" onClick={() => accountAction("security")}><ChatIcon name="shield" size={17}/>Account security</button>
            <button type="button" onClick={() => accountAction("password")}><ChatIcon name="lock" size={17}/>Change password</button>
            <button type="button" disabled={authBusy} onClick={() => accountAction("logout")}><ChatIcon name="logout" size={17}/>Logout</button>
            <button type="button" className="nt-danger-text" onClick={() => accountAction("delete")}><ChatIcon name="trash" size={17}/>Delete account</button>
          </div>}
          <button ref={accountRef} type="button" className="nt-account-button"
            aria-label="Account settings" aria-expanded={showSettings} onClick={event => { event.stopPropagation(); onToggleSettings(); }}>
            <Avatar name={username} size="small"/>
            <span className="nt-account-copy"><strong>{username}</strong><span>My account</span></span>
            <ChatIcon name="more" size={20}/>
          </button>
        </div>
      </aside>

      <main className="chat-panel" aria-label="Chat conversation">
        <header className="chat-header">
          {activeChat ? <>
            <button ref={backRef} type="button" className="nt-icon-button chat-back" aria-label="Back to contacts" onClick={back}><ChatIcon name="back"/></button>
            <Avatar name={activeName} online={online.has(activeChat)} size="small"/>
            <div className="nt-chat-identity">
              <h2>{activeName}</h2>
              <span className={online.has(activeChat) ? "nt-person-online" : ""}>{!connected ? "Presence unavailable" : online.has(activeChat) ? "Online" : "Offline"}</span>
            </div>
          </> : <div className="nt-chat-identity"><h2>Messages</h2></div>}
          <div className={`nt-connection${connected ? " is-connected" : ""}`} aria-live="polite">
            <span aria-hidden="true"/><span>{connectionLabel}</span>
          </div>
        </header>

        <div className="chat-history" ref={historyRef} onScroll={event => {
          const el = event.currentTarget;
          shouldFollow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
        }}>
          {activeChat && activeHistory?.before && <div className="nt-history-page">
            <button type="button" disabled={!connected || activeHistory.loading} onClick={loadOlder}>
              {activeHistory.loading ? "Loading older messages…" : activeHistory.error ? "Retry loading older messages" : "Load older messages"}
            </button>
            {activeHistory.error && <p role="status">Older messages could not be loaded. Please retry.</p>}
          </div>}
          {!activeChat ? <div className="nt-empty-state">
            <span className="nt-empty-icon"><ChatIcon name="chat" size={32}/></span>
            <h2>Select a chat to start messaging</h2>
          </div> : visibleMessages.length === 0 ? <div className="nt-empty-state">
            <span className="nt-empty-icon"><ChatIcon name="chat" size={30}/></span>
            <h2>{activeHistory?.before ? "Older messages available" : "No messages yet"}</h2>
            {!activeHistory?.before && <p>Send the first message to {activeName}.</p>}
          </div> : <div className="nt-message-list">
            {visibleMessages.map((msg, index) => {
              const outgoing = msg.sender === username;
              const currentDate = dateLabel(msg.time);
              const previous = visibleMessages[index - 1];
              const sameGroup = previous && previous.sender === msg.sender && dateLabel(previous.time) === currentDate;
              return <div key={msg.id || index} data-message-id={msg.id}>
                {currentDate && (!previous || dateLabel(previous.time) !== currentDate) && <div className="nt-date-separator"><span>{currentDate}</span></div>}
                <div className={`nt-message-row ${outgoing ? "nt-message-outgoing" : "nt-message-incoming"}${sameGroup ? " nt-message-grouped" : ""}`}>
                  {!outgoing && <div className="nt-message-avatar">{!sameGroup && <Avatar name={msg.sender} size="tiny"/>}</div>}
                  <div className="chat-bubble" onContextMenu={event => openOptions(event, msg, true)}>
                    {!msg.deleted && msg.replyTo && <div className="nt-reply-quote">
                      {msg.reply ? <><strong>{msg.reply.sender === username ? "You" : msg.reply.sender}</strong><span>{msg.reply.text}</span></>
                        : <span>Original message unavailable</span>}
                    </div>}
                    <div className={`nt-message-text${msg.deleted ? " nt-message-deleted" : ""}`}>{msg.deleted ? "This message was deleted" : msg.text || msg.content}</div>
                    <div className="nt-message-meta">{!msg.deleted && msg.editedAt && <span title={`Edited ${timeLabel(msg.editedAt)}`}>Edited</span>}<time dateTime={msg.time}>{timeLabel(msg.time)}</time>{outgoing && <Receipt status={msg.status}/>}</div>
                    <button type="button" className="nt-message-options nt-icon-button" aria-label="Message options"
                      aria-expanded={!!menu && menu.msg.id === msg.id} onClick={event => openOptions(event, msg)}><ChatIcon name="more" size={16}/></button>
                  </div>
                </div>
              </div>;
            })}
          </div>}
        </div>
        {typingUser && typingUser === activeChat && <p className="nt-typing" aria-live="polite">{typingUser} is typing…</p>}
        <form className="chat-composer" onSubmit={event => { event.preventDefault(); shouldFollow.current = true; onSend(); }}>
          {activeChat && !connected && <p className="nt-draft-notice">Your draft will be kept while the connection recovers.</p>}
          {replyId && <div className="nt-reply-draft">
            <div><strong>{replyTarget ? `Replying to ${replyTarget.sender === username ? "yourself" : replyTarget.sender}` : "Original message unavailable"}</strong>
              <span>{replyTarget ? replyTarget.text || replyTarget.content : "Cancel the reply or load the original message again."}</span></div>
            <button type="button" className="nt-icon-button" aria-label="Cancel reply" disabled={replyBusy} onClick={onCancelReply}><ChatIcon name="close" size={18}/></button>
          </div>}
          <div className="nt-composer-input">
            <input ref={composerRef} value={text} onChange={event => onText(event.target.value)} disabled={!activeChat || replyBusy}
              placeholder="Type a message" aria-label="Type a message" autoComplete="off"
              onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); shouldFollow.current = true; onSend(); } }}/>
            <button type="submit" className="nt-send" aria-label="Send message" disabled={!activeChat || !connected || !text.trim() || replyBusy || (!!replyId && (!replyTarget || !messageActions))}>
              <ChatIcon name="send" size={20}/>
            </button>
          </div>
        </form>
      </main>

      {selectedMenuMessage && <div ref={messageMenuRef} className="nt-message-menu"
        style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 208)), top: Math.max(8, Math.min(menu.y, window.innerHeight - (messageActions ? 208 : 112))) }}
        aria-label="Message actions" onClick={event => event.stopPropagation()}>
        {messageActions && !selectedMenuMessage.deleted && <>
          <button type="button" disabled={!connected || replyBusy} onClick={() => { onReply(selectedMenuMessage); composerRef.current?.focus(); }}>
            <ChatIcon name="reply" size={17}/>Reply
          </button>
          {selectedMenuMessage.sender === username && <button type="button" disabled={!connected} onClick={() => onEdit(selectedMenuMessage)}>
            <ChatIcon name="edit" size={17}/>Edit message
          </button>}
        </>}
        <button type="button" onClick={() => { onDelete("delete_for_me", selectedMenuMessage); messageTriggerRef.current?.focus(); }}>
          <ChatIcon name="trash" size={17}/>Delete for me
        </button>
        {selectedMenuMessage.sender === username && !selectedMenuMessage.deleted && <button type="button" className="nt-danger-text" onClick={() => { onDelete("delete_for_everyone", selectedMenuMessage); messageTriggerRef.current?.focus(); }}>
          <ChatIcon name="trash" size={17}/>Delete for everyone
        </button>}
      </div>}
      {children}
    </div>
  );
}


