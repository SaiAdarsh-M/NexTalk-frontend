import { useEffect, useState } from "react";
import "./auth.css";

// Input stays masked by default and is re-masked when its value is cleared.
export default function PasswordInput({ style, value, disabled, ...props }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => { if (!value) setVisible(false); }, [value]);
  const label = props["aria-label"] || props.placeholder || "Password";
  return (
    <div className="password-field" style={style}>
      <input {...props} aria-label={label} value={value} disabled={disabled}
        type={visible && value ? "text" : "password"} />
      <button type="button" className="password-toggle" disabled={disabled || !value}
        aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
        onClick={() => setVisible(previous => !previous)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {visible && <path d="m3 3 18 18" />}
        </svg>
      </button>
    </div>
  );
}
