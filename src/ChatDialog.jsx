import { useEffect, useId, useRef } from "react";
import { ChatIcon } from "./ChatWorkspace.jsx";

// Keep keyboard focus within modal account controls and restore it on dismissal.
export default function ChatDialog({ title, onClose, busy = false, children }) {
  const titleId = useId();
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);

  const handleKey = event => {
    if (event.key === "Escape" && !busy) { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab") return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex='0']") || []);
    if (!focusable.length) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === focusable[0] || document.activeElement === dialogRef.current)) {
      event.preventDefault(); focusable.at(-1).focus();
    } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus(); }
  };
  return <div className="nt-dialog-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
      className="nt-dialog" tabIndex={-1} onKeyDown={handleKey}>
      <div className="nt-dialog-header"><h2 id={titleId}>{title}</h2>
        <button className="nt-icon-button" type="button" aria-label={`Close ${title.toLowerCase()}`} disabled={busy} onClick={onClose}><ChatIcon name="close"/></button>
      </div>
      {children}
    </section>
  </div>;
}
