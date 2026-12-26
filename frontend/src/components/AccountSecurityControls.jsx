import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRound, ShieldCheck, Building2, Copy, LockKeyhole } from "lucide-react";
import { confirmMfaEnrollment, disableMfa, startMfaEnrollment, getMfaStatus, regenerateMfaRecoveryCodes, getWorkspaces, updateWorkspace } from "../services/api";
import { useWorkspace } from "../state/AuthWorkspace";

function retryHint(error) {
  return error?.retryAfter ? ` Retry-After: ${error.retryAfter}.` : "";
}

export default function AccountSecurityControls() {
  const { role, organization, switchWorkspace, expire, setSecurityPollingPaused } = useWorkspace();
  const navigate = useNavigate();
  const [enrollPassword, setEnrollPassword] = useState("");
  const [enrollment, setEnrollment] = useState(null);
  const [enrollOtp, setEnrollOtp] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const recoveryCodesRef = useRef([]);
  const expireRef = useRef(expire);
  useEffect(() => { expireRef.current = expire; }, [expire]);
  useEffect(() => { recoveryCodesRef.current = recoveryCodes; }, [recoveryCodes]);
  useEffect(() => () => {
    if (recoveryCodesRef.current.length > 0) { setSecurityPollingPaused(false); expireRef.current(); }
  }, [setSecurityPollingPaused]);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableMode, setDisableMode] = useState("otp");
  const [disableOtp, setDisableOtp] = useState("");
  const [disableRecovery, setDisableRecovery] = useState("");
  const [workspaceSlug, setWorkspaceSlug] = useState("");
  const [workspacePassword, setWorkspacePassword] = useState("");
  const [workspaceNeedsMfa, setWorkspaceNeedsMfa] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState("otp");
  const [workspaceOtp, setWorkspaceOtp] = useState("");
  const [workspaceRecovery, setWorkspaceRecovery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mfaStatus, setMfaStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState("");
  const [regenPassword, setRegenPassword] = useState("");
  const [regenOtp, setRegenOtp] = useState("");
  const [workspaces, setWorkspaces] = useState([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceSaving, setWorkspaceSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setStatusLoading(true); setStatusError("");
    Promise.allSettled([getMfaStatus(controller.signal), getWorkspaces(controller.signal)])
      .then(([mfa, workspaceData]) => {
        if (controller.signal.aborted) return;
        if (mfa.status === "fulfilled") setMfaStatus(mfa.value);
        if (workspaceData.status === "fulfilled") {
          setWorkspaces(workspaceData.value);
          setWorkspaceName(workspaceData.value.find(item => item.slug === organization)?.name || "");
        }
        const failures = [mfa, workspaceData].filter(result => result.status === "rejected");
        if (failures.some(result => result.reason.status === 401)) expire();
        else setStatusError(failures.map(result => result.reason.message).join(" "));
      })
      .catch(failure => {
        if (controller.signal.aborted) return;
        if (failure.status === 401) expire();
        setStatusError(failure.message || "Could not load MFA and workspace settings.");
      })
      .finally(() => { if (!controller.signal.aborted) setStatusLoading(false); });
    return () => controller.abort();
  }, [organization, expire]);

  async function beginEnrollment(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await startMfaEnrollment(enrollPassword);
      if (typeof result?.secret !== "string" || typeof result?.uri !== "string") throw new Error("The backend returned an invalid MFA enrollment response.");
      setEnrollment({ secret: result.secret, uri: result.uri }); setEnrollOtp("");
      setNotice("Enrollment secret received. Add it to your authenticator app, then confirm with the current six-digit code.");
    } catch (failure) {
      if (failure.status === 401 && failure.code === "SESSION_REQUIRED") expire();
      setError((failure.message || "Could not start MFA enrollment.") + retryHint(failure));
    } finally { setBusy(false); }
  }

  async function confirmEnrollment(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    setSecurityPollingPaused(true);
    try {
      const result = await confirmMfaEnrollment(enrollPassword, enrollOtp);
      if (!Array.isArray(result?.recoveryCodes) || result.recoveryCodes.length !== 10 || !result.recoveryCodes.every(code => typeof code === "string" && /^[a-f0-9]{32}$/i.test(code))) throw new Error("MFA was confirmed, but the recovery-code response was invalid. Contact an administrator before leaving this page.");
      setSecurityPollingPaused(true);
      setRecoveryCodes(result.recoveryCodes);
      setEnrollment(null); setEnrollOtp(""); setEnrollPassword("");
      setNotice("MFA enabled. Save each recovery code securely; this is the only display of these codes.");
    } catch (failure) {
      setSecurityPollingPaused(false);
      if (failure.status === 401 && failure.code === "SESSION_REQUIRED") expire();
      setError((failure.message || "Could not confirm MFA enrollment.") + retryHint(failure));
    } finally { setBusy(false); }
  }

  async function copyRecoveryCodes() {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setNotice("Recovery codes copied. Keep them in a secure password manager.");
    } catch {
      setError("Clipboard access was denied. Select and copy the recovery codes manually.");
    }
  }

  function finishRecoverySetup() {
    setRecoveryCodes([]); setEnrollment(null); setEnrollPassword(""); setEnrollOtp("");
    setSecurityPollingPaused(false); expire(); navigate("/login", { replace: true });
  }

  async function regenerateCodes(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    setSecurityPollingPaused(true);
    try {
      const result = await regenerateMfaRecoveryCodes(regenPassword, regenOtp);
      if (!Array.isArray(result?.recoveryCodes) || result.recoveryCodes.length !== 10 || !result.recoveryCodes.every(code => typeof code === "string" && /^[a-f0-9]{32}$/i.test(code))) throw new Error("The backend returned an invalid recovery-code set.");
      setSecurityPollingPaused(true); setRecoveryCodes(result.recoveryCodes);
      setRegenPassword(""); setRegenOtp("");
      setNotice("Recovery codes regenerated. Previous codes are no longer valid. Save these codes before continuing.");
    } catch (failure) {
      setSecurityPollingPaused(false);
      if (failure.status === 401 && failure.code === "SESSION_REQUIRED") expire();
      setError((failure.message || "Could not regenerate recovery codes.") + retryHint(failure));
    } finally { setBusy(false); }
  }

  async function saveWorkspaceName(event) {
    event.preventDefault();
    const current = workspaces.find(item => item.slug === organization) || workspaces[0];
    if (!current || !workspaceName.trim()) return;
    setWorkspaceSaving(true); setError(""); setNotice("");
    try {
      const result = await updateWorkspace(current.slug, workspaceName.trim(), current.version);
      const updated = result?.workspace;
      if (updated) setWorkspaces(items => items.map(item => item.slug === updated.slug ? updated : item));
      setNotice("Workspace name updated.");
    } catch (failure) {
      if (failure.status === 401) expire();
      if (failure.status === 409 || failure.status === 428) {
        try {
          const latest = await getWorkspaces();
          setWorkspaces(latest);
          setStatusError("Workspace changed elsewhere. Latest version loaded. Review your edits before saving again.");
        } catch (reloadFailure) {
          setStatusError(reloadFailure.message || "Could not reload the current workspace version.");
        }
      }
      else setError(failure.message || "Could not update workspace name.");
    } finally { setWorkspaceSaving(false); }
  }

  async function disableEnrollment(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const verification = disableMode === "otp" ? { otp: disableOtp } : { recoveryCode: disableRecovery.trim() };
    try {
      await disableMfa(disablePassword, verification);
      setDisablePassword(""); setDisableOtp(""); setDisableRecovery("");
      expire(); navigate("/login", { replace: true });
    } catch (failure) {
      if (failure.status === 401 && failure.code === "SESSION_REQUIRED") expire();
      setError((failure.message || "Could not disable MFA.") + retryHint(failure));
    } finally { setBusy(false); }
  }

  async function changeWorkspace(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const verification = !workspaceNeedsMfa ? undefined : workspaceMode === "otp" ? { otp: workspaceOtp } : { recoveryCode: workspaceRecovery.trim() };
    try {
      await switchWorkspace(workspaceSlug.trim(), workspacePassword, verification);
      setWorkspaceSlug(""); setWorkspacePassword(""); setWorkspaceNeedsMfa(false); setWorkspaceOtp(""); setWorkspaceRecovery("");
      setNotice(`Workspace switched to ${workspaceSlug.trim()}.`);
    } catch (failure) {
      if (failure.status === 401 && failure.code === "MFA_REQUIRED") {
        setWorkspaceNeedsMfa(true); setError("This workspace requires MFA. Enter one authenticator or recovery code.");
      } else {
        if (failure.status === 401 && failure.code === "SESSION_REQUIRED") expire();
        setError((failure.message || "Could not switch workspace.") + retryHint(failure));
      }
    } finally { setBusy(false); }
  }

  return <>
    <section className="panel mt-5 p-5" aria-label="Workspace security settings">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-main"><KeyRound size={17}/> Multi-factor authentication</h2>
      <p className="mb-3 text-[11px] text-muted">TOTP authenticator and one-time recovery codes. Status and recovery-code rotation are read from the authenticated backend.</p>
      {statusLoading ? <p role="status" className="mb-3 text-xs text-muted">Loading MFA status…</p> : mfaStatus && <div className="mb-3 flex flex-wrap gap-3 rounded-lg border border-ui bg-[var(--panel-2)] p-3 text-[10px] text-muted"><span>MFA: <strong className="text-main">{mfaStatus.enabled ? "Enabled" : "Disabled"}</strong></span><span>Enrollment: <strong className="text-main">{mfaStatus.enrollmentPending ? "Pending" : "Not pending"}</strong></span><span>Recovery codes remaining: <strong className="text-main">{mfaStatus.recoveryCodesRemaining}</strong></span></div>}
      {statusError && <p role="alert" className="mb-3 text-xs text-red-400">{statusError}</p>}
      {recoveryCodes.length > 0 ? <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
        <h3 className="text-xs font-semibold text-main">Save your recovery codes now</h3>
        <p className="my-2 text-[10px] text-muted">These codes are shown only in this component's memory. Each code is single-use. Do not share them or store them in chat.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{recoveryCodes.map(code=><code key={code} className="select-all rounded-lg border border-ui bg-[var(--panel-2)] px-3 py-2 text-xs tracking-wide">{code}</code>)}</div>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={copyRecoveryCodes} className="panel-soft flex items-center gap-2 rounded-lg px-3 py-2 text-xs"><Copy size={13}/> Copy codes</button><button type="button" onClick={finishRecoverySetup} className="accent-bg rounded-lg px-3 py-2 text-xs font-semibold text-slate-950">I saved my codes — continue to sign in</button></div>
      </div> : <>
        <form onSubmit={enrollment ? confirmEnrollment : beginEnrollment} className="rounded-xl border border-ui bg-[var(--panel-2)] p-4">
          <h3 className="mb-3 text-xs font-semibold text-main">{enrollment ? "Confirm authenticator enrollment" : "Start authenticator enrollment"}</h3>
          <label className="block text-[10px] text-muted">Current account password<input type="password" required autoComplete="current-password" value={enrollPassword} onChange={event=>setEnrollPassword(event.target.value)} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
          {enrollment && <div className="mt-3 rounded-lg border border-ui p-3"><p className="text-[10px] text-muted">Manual setup secret</p><code className="mt-1 block select-all break-all text-xs text-main">{enrollment.secret}</code><p className="mt-3 text-[10px] text-muted">Authenticator URI</p><code className="mt-1 block select-all break-all text-[10px] text-main">{enrollment.uri}</code><label className="mt-3 block text-[10px] text-muted">Six-digit authenticator code<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={enrollOtp} onChange={event=>setEnrollOtp(event.target.value.replace(/[^0-9]/g,""))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-sm tracking-[.3em]"/></label></div>}
          <button type="submit" disabled={busy || !enrollPassword || (Boolean(enrollment) && enrollOtp.length!==6)} className="accent-bg mt-3 rounded-lg px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">{busy?"Please wait…":enrollment?"Confirm & enable MFA":"Start MFA enrollment"}</button>
          {enrollment && <button type="button" onClick={()=>{setEnrollment(null);setEnrollOtp("");}} className="ml-2 rounded-lg border border-ui px-3 py-2 text-xs text-muted">Cancel setup</button>}
        </form>
        {mfaStatus?.enabled && <form onSubmit={regenerateCodes} className="mt-3 rounded-xl border border-ui p-4">
          <h3 className="mb-2 text-xs font-semibold text-main">Regenerate recovery codes</h3>
          <p className="mb-3 text-[10px] text-muted">Requires the current password and an unused current TOTP. All existing recovery codes are replaced and sessions are revoked.</p>
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-[10px] text-muted">Current password<input type="password" autoComplete="current-password" value={regenPassword} onChange={event=>setRegenPassword(event.target.value)} required className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label><label className="text-[10px] text-muted">Unused six-digit TOTP<input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={regenOtp} onChange={event=>setRegenOtp(event.target.value.replace(/[^0-9]/g,""))} required className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs tracking-[.3em]"/></label></div>
          <button type="submit" disabled={busy || !regenPassword || regenOtp.length!==6} className="panel-soft mt-3 rounded-lg px-3 py-2 text-xs disabled:opacity-40">Regenerate codes and sign in again</button>
        </form>}
        <form onSubmit={disableEnrollment} className="mt-3 rounded-xl border border-ui p-4">
          <h3 className="mb-3 text-xs font-semibold text-main">Disable MFA</h3>
          <label className="block text-[10px] text-muted">Current account password<input type="password" required autoComplete="current-password" value={disablePassword} onChange={event=>setDisablePassword(event.target.value)} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
          <div className="my-3 flex flex-wrap gap-2"><button type="button" onClick={()=>{setDisableMode("otp");setDisableRecovery("");}} aria-pressed={disableMode==="otp"} className={`rounded-lg border px-3 py-2 text-[10px] ${disableMode==="otp"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Authenticator code</button><button type="button" onClick={()=>{setDisableMode("recovery");setDisableOtp("");}} aria-pressed={disableMode==="recovery"} className={`rounded-lg border px-3 py-2 text-[10px] ${disableMode==="recovery"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Recovery code</button></div>
          {disableMode==="otp" ? <label className="block text-[10px] text-muted">6-digit code<input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={disableOtp} onChange={event=>setDisableOtp(event.target.value.replace(/[^0-9]/g,""))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-sm tracking-[.3em]" required/></label> : <label className="block text-[10px] text-muted">Unused recovery code<input type="text" maxLength={32} value={disableRecovery} onChange={event=>setDisableRecovery(event.target.value.trim())} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs" required/></label>}
          <button type="submit" disabled={busy || !disablePassword || (disableMode==="otp"?disableOtp.length!==6:disableRecovery.length!==32)} className="panel-soft mt-3 rounded-lg px-3 py-2 text-xs disabled:opacity-40">Disable MFA and sign in again</button>
        </form>
      </>}
    </section>

    <section className="panel mt-5 p-5" aria-label="Workspace switching">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-main"><Building2 size={17}/> Workspace / organization</h2>
      <p className="mb-3 text-[11px] text-muted">The workspace API returns only the current organization; it does not expose global tenant discovery or workspace creation.</p>
      {role !== "admin" && workspaces.map(item => <p key={item.slug} className="mb-3 text-xs text-muted">Current workspace · {item.name}</p>)}
      {role === "admin" && workspaces.map(item => <form key={item.slug} onSubmit={saveWorkspaceName} className="mb-4 rounded-lg border border-ui bg-[var(--panel-2)] p-3"><p className="mb-2 text-[10px] text-muted">Current workspace: <strong className="text-main">{item.name}</strong> · {item.slug} · version {item.version}</p><label className="block text-[10px] text-muted">Workspace display name<input value={workspaceName} maxLength={100} onChange={event=>setWorkspaceName(event.target.value)} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs" required/></label><button type="submit" disabled={workspaceSaving || !workspaceName.trim() || workspaceName.trim()===item.name} className="panel-soft mt-2 rounded-lg px-3 py-2 text-xs disabled:opacity-40">{workspaceSaving?"Saving…":"Save workspace name"}</button></form>)}
      <form onSubmit={changeWorkspace} className="grid gap-3 md:grid-cols-2">
        <label className="text-[10px] text-muted">Known organization slug<input type="text" required pattern="[a-z][a-z0-9_]{0,29}" value={workspaceSlug} onChange={event=>{setWorkspaceSlug(event.target.value);setWorkspaceNeedsMfa(false);}} placeholder="example_org" className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
        <label className="text-[10px] text-muted">Current account password<input type="password" required autoComplete="current-password" value={workspacePassword} onChange={event=>setWorkspacePassword(event.target.value)} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs"/></label>
        {workspaceNeedsMfa && <div className="md:col-span-2 rounded-lg border border-ui p-3"><div className="mb-2 flex gap-2"><button type="button" onClick={()=>{setWorkspaceMode("otp");setWorkspaceRecovery("");}} aria-pressed={workspaceMode==="otp"} className={`rounded-lg border px-3 py-2 text-[10px] ${workspaceMode==="otp"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Authenticator code</button><button type="button" onClick={()=>{setWorkspaceMode("recovery");setWorkspaceOtp("");}} aria-pressed={workspaceMode==="recovery"} className={`rounded-lg border px-3 py-2 text-[10px] ${workspaceMode==="recovery"?"border-[var(--accent)] accent-soft":"border-ui text-muted"}`}>Recovery code</button></div>{workspaceMode==="otp"?<label className="text-[10px] text-muted">6-digit code<input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={workspaceOtp} onChange={event=>setWorkspaceOtp(event.target.value.replace(/[^0-9]/g,""))} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-sm tracking-[.3em]" required/></label>:<label className="text-[10px] text-muted">Unused recovery code<input type="text" maxLength={32} value={workspaceRecovery} onChange={event=>setWorkspaceRecovery(event.target.value.trim())} className="input-ui mt-1 block w-full rounded-lg px-3 py-2 text-xs" required/></label>}</div>}
        <div className="md:col-span-2"><button type="submit" disabled={busy || !workspaceSlug.trim() || !workspacePassword || (workspaceNeedsMfa && (workspaceMode==="otp"?workspaceOtp.length!==6:workspaceRecovery.length!==32))} className="accent-bg flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"><LockKeyhole size={13}/>{busy?"Please wait…":"Verify & switch workspace"}</button></div>
      </form>
    </section>
    {(error || notice) && <p role={error?"alert":"status"} className={`mt-3 text-xs ${error?"text-red-400":"text-emerald-500"}`}>{error || notice}</p>}
  </>;
}
