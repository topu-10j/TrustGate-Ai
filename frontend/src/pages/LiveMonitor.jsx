import { useState, useEffect, useRef } from "react";
import { ScanSearch, ShieldCheck, LockKeyhole, FileSearch, Loader2, Copy } from "lucide-react";
import PageHeader from "../components/PageHeader";
import StatusPill from "../components/StatusPill";
import { scanPrompt } from "../services/api";
import CombinedRiskCard from "../features/model-dashboard/components/CombinedRiskCard";
import { combinedRiskDisplayDecision } from "../utils/combinedRisk";
import { useWorkspace } from "../state/AuthWorkspace";

export default function LiveMonitor() {
  const { user, expire, sessionError } = useWorkspace();
  const scan = useRef(null);
  useEffect(() => () => scan.current?.abort(), []);
  const [prompt,setPrompt]=useState(""); const [result,setResult]=useState(null); const [loading,setLoading]=useState(false); const [error,setError]=useState(""); const [copyStatus,setCopyStatus]=useState(""); const [failureSecurity,setFailureSecurity]=useState(null);
  function clear() { scan.current?.abort(); scan.current=null; setPrompt(""); setResult(null); setFailureSecurity(null); setError(""); setCopyStatus(""); setLoading(false); }
  async function handleScan() {
    if (!prompt.trim() || !user || scan.current) return;
    const request = new AbortController(); scan.current=request; setLoading(true); setError(""); setResult(null); setFailureSecurity(null); setCopyStatus("");
    try { const data=await scanPrompt(prompt.trim(),request.signal); if(!request.signal.aborted)setResult(data); }
    catch(failure) {
      if(request.signal.aborted)return;
      setFailureSecurity(failure.details?.security || null);
      if(failure.status===401)expire();
      else if(failure.status===429)setError(failure.message + (failure.retryAfter ? " Retry-After: " + failure.retryAfter + "." : ""));
      else if(failure.status===403&&failure.code==="PROMPT_BLOCKED")setError(failure.message||"This prompt was blocked by TrustGate security policy.");
      else if(failure.code==="MODEL_BLOCKED")setError(failure.message||"Security inspection blocked this content.");
      else if(failure.status===403&&failure.code==="ACCESS_DENIED")setError(failure.message||"You do not have permission to run a scan.");
      else if(failure.status===409&&failure.code==="MODEL_REVIEW_REQUIRED")setError(failure.message||"Mandatory model inspection requires review. No generated answer was released.");
      else if(failure.status===503&&failure.code==="MODEL_INSPECTION_UNAVAILABLE")setError(failure.message||"Mandatory model inspection is unavailable. The request was not treated as safe and no generated answer was released.");
      else setError(failure.message||"Inspection failed. No security result is available.");
    } finally { if(scan.current===request){scan.current=null;setLoading(false);} }
  }
  return <div className="mx-auto max-w-5xl"><PageHeader eyebrow="THREAT INSPECTION" title="Prompt Scanner" description="Submit text for authenticated backend inspection. Mandatory model failures are fail-closed; no browser-side risk score is calculated."/>
    {sessionError&&<p role="alert" className="mb-4 text-sm text-red-400">{sessionError}</p>}
    <div className="grid gap-5 lg:grid-cols-[1.35fr_.8fr]">
      <section className="panel p-5 md:p-6"><div className="mb-5 flex items-center gap-3"><div className="accent-soft rounded-xl p-3"><ScanSearch size={21}/></div><div><h3 className="text-sm font-semibold text-main">Live security inspection</h3><p className="text-[10px] text-muted">Backend Combined AI · input max 1,000 characters</p></div></div>
        <label htmlFor="prompt-scan-input" className="mb-2 block text-xs font-medium text-muted">Prompt / text to inspect</label><textarea id="prompt-scan-input" value={prompt} maxLength={1000} onChange={event=>setPrompt(event.target.value)} rows={8} placeholder="Paste the text you want TrustGate to inspect…" className="input-ui w-full resize-y rounded-xl p-3 text-xs leading-5 placeholder:text-subtle" disabled={!user||loading}/>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] text-muted">{prompt.length}/1,000 characters</span><div className="flex gap-2"><button type="button" onClick={clear} disabled={loading} className="panel-soft rounded-lg px-3 py-2 text-xs">Clear</button><button type="button" onClick={handleScan} disabled={!prompt.trim()||!user||loading} className="accent-bg flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">{loading?<Loader2 size={14} className="animate-spin"/>:<ScanSearch size={14}/>}{loading?"Inspecting…":"Run inspection"}</button></div></div>
        {error&&<p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">{error}</p>}
        <p className="mt-4 text-center text-[10px] text-subtle">The browser sends requests only to the authenticated backend API. Model workers remain private.</p>
      </section>
      <section className="panel p-5"><div className="flex items-center gap-2"><LockKeyhole className="accent-text" size={18}/><h3 className="text-sm font-semibold text-main">Latest inspection</h3></div>
        {failureSecurity ? <CombinedRiskCard security={failureSecurity}/> : result?<div className="mt-4 space-y-3"><div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted">Backend decision</span><StatusPill value={result.security?combinedRiskDisplayDecision(result.security):(result.decision||"UNKNOWN")}/></div><div><p className="mb-1 text-[10px] text-muted">Detection findings</p><p className="text-xs text-main">{Array.isArray(result.threats)?(result.threats.length?result.threats.join(", "):"No findings reported"):"Not reported by backend"}</p></div>{result.masked_prompt&&<div><p className="mb-1 text-[10px] text-muted">Backend-masked text</p><div className="flex items-start gap-2 rounded-lg bg-[var(--input)] p-3"><p className="min-w-0 flex-1 break-words text-[11px] text-muted">{result.masked_prompt}</p><button type="button" title="Copy masked text" onClick={async()=>{try{await navigator.clipboard.writeText(result.masked_prompt);setCopyStatus("Masked text copied.");}catch{setCopyStatus("Clipboard access was denied by the browser.");}}}><Copy size={14}/></button></div></div>}{copyStatus&&<p role="status" className="text-[10px] text-muted">{copyStatus}</p>}<CombinedRiskCard security={result.security}/><p className="flex items-center gap-1 text-[9px] text-subtle"><ShieldCheck size={12}/> Result supplied by backend inspection contract</p></div>:<div className="mt-5 flex flex-col items-center rounded-xl border border-dashed border-ui py-8 text-center"><FileSearch size={28} className="text-subtle"/><p className="mt-3 text-xs font-medium text-muted">No scan result yet</p><p className="mt-1 text-[10px] text-subtle">Enter text and run an inspection</p></div>}
      </section>
    </div>
  </div>;
}
