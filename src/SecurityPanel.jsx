import { useState } from "react";
import { api, responseError, readMailReceipt, pollMailStatus, mailStatusMessage } from "./api";
import PasswordInput from "./PasswordInput.jsx";

export default function SecurityPanel({ profile, onProfile, onClose, onReauth }) {
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [seed, setSeed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [email, setEmail] = useState("");
  const [emailNotice,setEmailNotice]=useState("");
  const execute = async (path, body, success) => {
    if (busy) return;
    setError(""); setBusy(true);
    try {
      const res = await api(path, { body });
      if (res.status === 401) { onReauth(); return; }
      if (!res.ok) { setError(await responseError(res, "Security request failed")); return; }
      await success(res);
    } catch { setError("Unable to reach the server. Try again."); }
    finally { setBusy(false); setOtp(""); }
  };
  const credentials = () => ({ password, ...(otp ? { otp } : {}) });
  const field = { width: "100%", boxSizing: "border-box", padding: 8, marginBottom: 8 };
  return <div role="dialog" aria-modal="true" aria-label="Account security" style={{position:"fixed",inset:0,zIndex:210,background:"#0009",display:"grid",placeItems:"center"}}>
    <div style={{background:"#1e293b",padding:20,borderRadius:12,width:"min(400px, 90vw)",maxHeight:"85vh",overflowY:"auto"}}>
      <h3>Account security</h3>
      <p>Recovery code: {profile.recoveryConfigured ? "Configured" : "Not configured"}. Authenticator: {profile.mfaEnabled ? "Enabled" : "Not enabled"}.</p>
      <PasswordInput style={{marginBottom:8}} autoComplete="current-password" aria-label="Security current password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Current password" />
      {(profile.mfaEnabled || seed) && <input style={field} inputMode="numeric" autoComplete="one-time-code" aria-label="Security authenticator code" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} placeholder="6-digit authenticator code" />}
      {error && <p role="alert">{error}</p>}
      <p>A recovery code can reset your password and remove MFA. Keep it offline; generating a new code invalidates the previous one.</p>
      <button disabled={busy || !password || !!seed} onClick={()=>execute("/recovery/generate",credentials(),async res=>{
        const data=await res.json();setRecoveryCode(data.recoveryCode);setSaved(false);setPassword("");onProfile({...profile,recoveryConfigured:true});
      })}>Generate recovery code</button>
      {recoveryCode && <div><p>Save this code now. It is shown only once:</p><code style={{overflowWrap:"anywhere",userSelect:"all"}}>{recoveryCode}</code>
        <p><label><input type="checkbox" checked={saved} onChange={e=>{setSaved(e.target.checked);if(e.target.checked)setRecoveryCode("");}} /> I saved the recovery code securely.</label></p></div>}
      <hr />
      <p>Email: {profile.emailVerified ? "Verified" : profile.emailAvailable ? "Not verified" : "Delivery not configured"}</p>
      {profile.emailAvailable && !profile.emailVerified && <><input type="email" style={field} aria-label="Email address to verify" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Email address" />
        <button disabled={busy || !password || !email || (profile.mfaEnabled && otp.length!==6)} onClick={()=>execute("/email/enroll",{...credentials(),email},async res=>{
          setPassword("");
          const info=await readMailReceipt(res);
          setEmailNotice(mailStatusMessage(info.status,email,"verification"));
          if(info.receipt)setEmailNotice(mailStatusMessage(await pollMailStatus(info.receipt),email,"verification"));
        })}>Send verification link</button>
        {emailNotice && <p role="status">{emailNotice}</p>}</>}
      <hr />
      {!profile.mfaAvailable && !profile.mfaEnabled ? <p>Authenticator enrollment is not configured on this server.</p> : profile.mfaEnabled ?
        <button disabled={busy || !password || otp.length!==6} onClick={()=>execute("/mfa/disable",credentials(),onReauth)}>Disable authenticator</button> :
        !seed ? <button disabled={busy || !password || !profile.recoveryConfigured || !!recoveryCode} onClick={()=>execute("/mfa/start",credentials(),async res=>setSeed((await res.json()).secret))}>Set up authenticator</button> :
        <div><p>Add a time-based account in your authenticator app using this setup key. Enter the code to finish. The server will require you to sign in again with a fresh code.</p>
          <code style={{overflowWrap:"anywhere",userSelect:"all"}}>{seed}</code><p><button disabled={busy || !password || otp.length!==6} onClick={()=>execute("/mfa/enable",credentials(),onReauth)}>Confirm authenticator</button></p></div>}
      <p><button disabled={busy} onClick={onClose}>Close</button></p>
    </div>
  </div>;
}
