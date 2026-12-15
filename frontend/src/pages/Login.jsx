import { useState } from "react";
import { ArrowRight, LockKeyhole, ShieldCheck, Eye, EyeOff, KeyRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useWorkspace } from "../state/AuthWorkspace";
import { IS_MOCK_MODE } from "../services/api";

export default function Login() {
  const { signIn, authError, authLoading } = useWorkspace();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organization, setOrganization] = useState("default");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [verificationMode, setVerificationMode] = useState("otp");
  const [otp, setOtp] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const navigate = useNavigate();

  async function submit(event) {
    event.preventDefault();
    setError("");
    const verification = !mfaRequired ? undefined : verificationMode === "otp" ? { otp } : { recoveryCode: recoveryCode.trim() };
    try {
      await signIn(email.trim(), password, verification, IS_MOCK_MODE ? undefined : organization.trim() || undefined);
      setPassword(""); setOtp(""); setRecoveryCode("");
      navigate("/", { replace: true });
    } catch (failure) {
      if (failure.status === 401 && failure.code === "MFA_REQUIRED") {
        setMfaRequired(true);
        setError("Two-factor verification is required for this account.");
      } else if (failure.code === "INVALID_MFA") {
        setError("The verification code is invalid or has already been used. Try the current authenticator code or another unused recovery code.");
      } else if (failure.code === "MFA_RATE_LIMIT") {
        setError(`Too many verification attempts. Retry-After: ${failure.retryAfter || "not supplied"}.`);
      } else if (failure.status === 401) {
        setError("Email or password is incorrect.");
      } else if (failure.status === 403) {
        setError("Your account is not allowed to sign in to this workspace.");
      } else {
        setError(failure.message || "Sign-in failed.");
      }
    }
  }

  function resetChallenge() {
    setMfaRequired(false); setOtp(""); setRecoveryCode(""); setError("");
  }

  return <main className="login-shell">
    <header className="login-header"><div className="login-brand"><span className="login-brand-mark"><ShieldCheck size={22}/></span>TrustGate <b>AI</b></div><div className="login-contact"><LockKeyhole size={14}/> Secure workspace authentication</div><nav className="login-nav"><span>Security</span><span>·</span><span>AI Protection</span><span>·</span><span>Workspace</span></nav></header>
    <div className="login-proof"><span className="proof-number">TG</span><span className="proof-copy">AI Security<br/>Workspace</span></div>
    <div className="login-main"><section className="login-hero"><div className="hero-kicker flex items-center gap-3 text-xs font-bold"><span/>SECURE ACCESS</div><h1>Protect your<br/>workspace.</h1><div className="hero-outline">Detect threats.</div><p>Monitor suspicious prompts, secure AI conversations, and review access decisions with TrustGate.</p><div className="hero-link">Security Overview <ArrowRight size={16}/></div><div className="mt-7 flex flex-wrap gap-2 text-[11px] font-semibold"><span className="rounded-full border border-black/15 px-3 py-2">Live Threat Monitoring</span><span className="rounded-full border border-black/15 px-3 py-2">AI Prompt Scanning</span><span className="rounded-full border border-black/15 px-3 py-2">Audit-ready Logs</span></div></section>
      <div className="login-card-wrap"><form className="login-card" onSubmit={submit}>
        <h2 className="login-card-title">Welcome back</h2><p className="login-card-subtitle">Sign in to your TrustGate workspace</p>
        {!IS_MOCK_MODE && <><label className="login-label" htmlFor="tg-organization">Workspace slug</label><div className="login-field"><input id="tg-organization" type="text" value={organization} onChange={event => { setOrganization(event.target.value); resetChallenge(); }} autoComplete="organization" placeholder="default" pattern="[a-z][a-z0-9_]{0,29}" title="Use a lowercase organization slug." required/></div></>}
        {IS_MOCK_MODE && <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-[10px] text-amber-600">TEST-ONLY FIXTURE MODE — no real organization is selected.</p>}
        <label className="login-label" htmlFor="tg-email">Workspace Email</label><div className="login-field"><input id="tg-email" type="email" value={email} onChange={event => { setEmail(event.target.value); resetChallenge(); }} autoComplete="username" placeholder="you@company.com" required/></div>
        <label className="login-label" htmlFor="tg-password">Password</label><div className="login-field"><input id="tg-password" type={showPassword?"text":"password"} value={password} onChange={event => { setPassword(event.target.value); resetChallenge(); }} autoComplete="current-password" placeholder="Enter password" required/><button type="button" aria-label={showPassword?"Hide password":"Show password"} onClick={()=>setShowPassword(v=>!v)} className="text-slate-500">{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>
        {mfaRequired && <section className="mt-4 rounded-xl border border-ui bg-[var(--panel-2)] p-3" aria-label="Two-factor verification">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-main"><KeyRound size={15}/> Two-factor verification</div>
          <div className="mb-3 flex gap-2"><button type="button" onClick={()=>{setVerificationMode("otp");setRecoveryCode("");setError("");}} aria-pressed={verificationMode==="otp"} className={`rounded-lg border px-3 py-2 text-[11px] ${verificationMode==="otp"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Authenticator code</button><button type="button" onClick={()=>{setVerificationMode("recovery");setOtp("");setError("");}} aria-pressed={verificationMode==="recovery"} className={`rounded-lg border px-3 py-2 text-[11px] ${verificationMode==="recovery"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Recovery code</button></div>
          {verificationMode === "otp" ? <label className="block text-xs text-muted" htmlFor="tg-otp">6-digit code<input id="tg-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={event=>setOtp(event.target.value.replace(/[^0-9]/g,""))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-sm tracking-[.3em]" required/></label> : <label className="block text-xs text-muted" htmlFor="tg-recovery">Unused recovery code<input id="tg-recovery" type="text" autoComplete="off" maxLength={32} value={recoveryCode} onChange={event=>setRecoveryCode(event.target.value.trim())} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-sm" required/></label>}
          <button type="button" onClick={resetChallenge} className="mt-2 text-[10px] text-muted underline">Back to password sign-in</button>
        </section>}
        <p className="login-disclaimer"><LockKeyhole size={14}/> Secure sign-in. Session uses HttpOnly cookies.</p>
        {(error||authError)&&<p role="alert" className="login-error">{error||authError}</p>}
        <button className="login-submit" type="submit" disabled={authLoading || (mfaRequired && (verificationMode === "otp" ? otp.length !== 6 : recoveryCode.length !== 32))}>{authLoading?"Signing in…":mfaRequired?"Verify & Sign In":"Sign In"}<ArrowRight size={17}/></button>
        <p className="login-terms">Access is controlled by your assigned TrustGate role and workspace membership.</p>
      </form></div></div>
    <footer className="login-footer"><span>TrustGate AI · Workspace Security</span><span><span>Privacy & Security</span><i>·</i><span>© TrustGate</span></span></footer>
  </main>;
}
