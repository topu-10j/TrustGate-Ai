import { useEffect, useRef, useState } from "react";
import { Globe, Loader2, ShieldAlert } from "lucide-react";
import StatusPill from "../../../components/StatusPill";
import CombinedRiskCard from "../../model-dashboard/components/CombinedRiskCard";
import { combinedRiskDisplayDecision } from "../../../utils/combinedRisk";
import { scanPrompt } from "../../../services/api";
import { useWorkspace } from "../../../state/AuthWorkspace";

/** Uses the authenticated backend orchestrator; it does not call a model worker from the browser. */
export default function PhishingScannerPanel() {
  const { expire } = useWorkspace();
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  const [text, setText] = useState(""); const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [result, setResult] = useState(null); const [failureSecurity, setFailureSecurity] = useState(null);
  async function handleAnalyze(event) {
    event.preventDefault(); if (!text.trim() || loading || active.current) return;
    const request = new AbortController(); active.current = request;
    setLoading(true); setError(""); setResult(null); setFailureSecurity(null);
    try {
      const data = await scanPrompt(text.trim(), request.signal);
      if (!request.signal.aborted) setResult(data);
    } catch (failure) {
      if (request.signal.aborted) return;
      setFailureSecurity(failure.details?.security || null);
      if (failure.status === 401) expire();
      else if (failure.status === 429) setError(failure.message + (failure.retryAfter ? ` Retry-After: ${failure.retryAfter}.` : ""));
      else if (failure.status === 403 && failure.code === "PROMPT_BLOCKED") setError(failure.message || "This prompt was blocked by TrustGate security policy.");
      else if (failure.code === "MODEL_BLOCKED") setError(failure.message || "Security inspection blocked this content.");
      else if (failure.status === 409 && failure.code === "MODEL_REVIEW_REQUIRED") setError(failure.message || "Mandatory model inspection requires review.");
      else if (failure.status === 503 && failure.code === "MODEL_INSPECTION_UNAVAILABLE") setError(failure.message || "Mandatory model inspection is unavailable. The content was not treated as safe.");
      else setError(failure.message || "Backend inspection failed. No model result is available.");
    } finally {
      if (active.current === request) { active.current = null; setLoading(false); }
    }
  }
  return <section className="panel p-5" aria-label="Backend text and URL security scanner">
    <div className="mb-4 flex items-center gap-2.5"><div className="accent-soft rounded-xl p-2.5"><Globe size={19}/></div><div><h3 className="text-sm font-semibold text-main">URL &amp; Message Security Scan</h3><p className="text-[11px] text-muted">Backend Combined AI text inspection · not an isolated phishing-model score</p></div></div>
    <form onSubmit={handleAnalyze} className="space-y-3"><label htmlFor="phish-input" className="block text-[11px] font-medium text-muted">URL or message content<input id="phish-input" value={text} maxLength={1000} onChange={event=>setText(event.target.value)} placeholder="Paste a suspicious URL or message (max 1,000 characters)…" className="input-ui mt-1 block w-full rounded-xl px-3 py-2.5 text-xs"/></label><button type="submit" disabled={!text.trim()||loading} className="accent-bg flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-40">{loading?<Loader2 size={14} className="animate-spin"/>:<ShieldAlert size={14}/>}{loading?"Inspecting…":"Inspect with backend"}</button></form>
    {error&&<p role="alert" className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">{error}</p>}
    {failureSecurity&&<div className="mt-3"><CombinedRiskCard security={failureSecurity}/></div>}
    {result&&<div className="mt-4 rounded-xl border border-ui bg-[var(--panel-2)] p-4"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-main">Backend decision</span><StatusPill value={result.security ? combinedRiskDisplayDecision(result.security) : (result.decision || "UNKNOWN")}/></div>{Array.isArray(result.threats)&&result.threats.length>0&&<p className="mt-2 text-xs text-amber-400">Findings: {result.threats.join(", ")}</p>}<CombinedRiskCard security={result.security}/></div>}
  </section>;
}
