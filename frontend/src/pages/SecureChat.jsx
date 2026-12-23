import { useEffect, useRef, useState } from "react";
import { Bot, Send, ShieldCheck, LockKeyhole, Sparkles, User, Loader2, ShieldAlert, Plus, Trash2, Clock3, RefreshCw } from "lucide-react";
import PageHeader from "../components/PageHeader";
import StatusPill from "../components/StatusPill";
import { GENERAL_CHAT_MODE_ENABLED, resetChatContext, getChatHistoryPage, deleteChatHistory } from "../services/api";
import { useWorkspace } from "../state/AuthWorkspace";
import { chatWarnings } from "../utils/chatWarnings";
import { classifyChatFailure, retryAfterDelay } from "../features/chat/services/chatErrors";
import ChatModeSelector from "../features/chat/components/ChatModeSelector";
import SourceCitations from "../features/chat/components/SourceCitations";
import CombinedRiskCard from "../features/model-dashboard/components/CombinedRiskCard";
import { combinedRiskDisplayDecision } from "../utils/combinedRisk";
import { sendSecureChatMessage } from "../features/chat/services/chatService";
const enterpriseStarters = [
  ["Ask office hours", "What are the office hours?"],
  ["Try budget question", "What is the confidential budget?"],
  ["Ask project deadline", "What is the project deadline?"],
];
const generalStarters = [
  ["Explain a concept", "How does a solar panel work?"],
  ["Draft an outline", "Outline a short presentation about teamwork."],
];
const generalWelcome = "Ask a general AI question.";
const welcome = "Welcome to TrustGate. Ask a question about workspace documents you are authorized to access.";

export default function SecureChat() {
  const { permissions, user, sessionError, expire, refreshAudit } = useWorkspace();
  const [messages, setMessages] = useState([{ id: 0, role: "assistant", content: welcome }]);
  const [value, setValue] = useState("");
  const [mode, setMode] = useState("enterprise");
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  useEffect(() => {
    if (!retryAt) return;
    let timer;
    const check = () => {
      const remaining = retryAt - Date.now();
      if (remaining <= 0) setRetryAt(0);
      else timer = window.setTimeout(check, Math.min(remaining, 2147483647));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [retryAt]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyCursor, setHistoryCursor] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [deletingHistoryId, setDeletingHistoryId] = useState(null);
  const bottom = useRef(null);
  const active = useRef(null);
  const reset = useRef(null);
  const sequence = useRef(0);
  const add = (item) => {
    const id = ++sequence.current;
    setMessages((old) => [...old, { id, ...item }]);
  };
  const historyRequest = useRef(null);
  const deletion = useRef(null);

  async function refreshHistory(cursor = null) {
    if (!user) return;
    historyRequest.current?.abort();
    const request = new AbortController();
    historyRequest.current = request;
    setHistoryLoading(true); setHistoryError("");
    try {
      const page = await getChatHistoryPage(mode, { limit: 25, cursor }, request.signal);
      if (request.signal.aborted) return;
      setHistoryItems(items => {
        if (!cursor) return page.history;
        const seen = new Set(items.map(item => item.id));
        return [...items, ...page.history.filter(item => !seen.has(item.id))];
      });
      setHistoryCursor(page.nextCursor);
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) expire();
      if (failure.status === 403 || failure.status === 404) { setHistoryItems([]); setHistoryCursor(null); }
      setHistoryError(failure.message || "Could not load chat history.");
    } finally {
      if (historyRequest.current === request) historyRequest.current = null;
      if (!request.signal.aborted) setHistoryLoading(false);
    }
  }

  useEffect(() => {
    setHistoryItems([]); setHistoryCursor(null); setDeletingHistoryId(null);
    refreshHistory();
    return () => {
      historyRequest.current?.abort();
      deletion.current?.abort();
      deletion.current = null;
    };
  }, [user, mode]);

  function changeMode(next) {
    if (next === mode || active.current || reset.current || deletion.current) return;
    setMode(next);
    setHistoryOpen(false);
    setValue("");
    setError("");
    setMessages([{ id: ++sequence.current, role: "assistant", content: next === "general" ? generalWelcome : welcome }]);
  }

  function loadMoreHistory() {
    if (historyCursor && !historyRequest.current) refreshHistory(historyCursor);
  }

  async function openHistoryEntry(entry) {
    setMessages([
      { id: ++sequence.current, role: "user", content: entry.question, mode: entry.mode },
      { id: ++sequence.current, role: "assistant", content: entry.answer, mode: entry.mode, history: true, historyId: entry.id, sources: Array.isArray(entry.sourceIds) ? entry.sourceIds.map(id => ({ id, title: id })) : [] }
    ]);
    setHistoryOpen(false); setError("");
  }

  async function removeHistoryEntry(id) {
    if (!id || deletion.current) return;
    const request = new AbortController();
    deletion.current = request;
    setDeletingHistoryId(id); setHistoryError("");
    try {
      await deleteChatHistory(id, request.signal);
      if (request.signal.aborted) return;
      historyRequest.current?.abort();
      historyRequest.current = null;
      setHistoryLoading(false);
      setHistoryItems(items => items.filter(item => item.id !== id));
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) expire();
      setHistoryError(failure.status === 404 ? "This history entry is no longer available." : failure.message || "Could not delete this history entry.");
    } finally {
      if (deletion.current === request) { deletion.current = null; setDeletingHistoryId(null); }
    }
  }
  async function resetChat(clearOnly) {
    if (!user || reset.current) return;
    active.current?.abort();
    active.current = null;
    setLoading(false);
    setError("");
    const request = new AbortController();
    reset.current = request;
    setResetting(true);
    try {
      await resetChatContext(request.signal);
      if (request.signal.aborted) return;
      setValue("");
      setMessages(clearOnly ? [] : [{ id: ++sequence.current, role: "assistant", content: mode === "general" ? generalWelcome : welcome }]);
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) expire();
      else setError("Could not reset the chat. " + failure.message);
    } finally {
      if (reset.current === request) {
        reset.current = null;
        if (!request.signal.aborted) setResetting(false);
      }
    }
  }

  useEffect(() => () => { active.current?.abort(); reset.current?.abort(); }, []);
  useEffect(() => {
    if (messages.length > 1) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  async function submit(text = value, retryMessageId = null, retryMode = null) {
    const message = text.trim();
    const messageMode = retryMode || mode;
    if (!message || !user || active.current || reset.current || Date.now() < retryAt) return;
    const request = new AbortController();
    active.current = request;
    if (!retryMessageId) setValue("");
    setError("");
    const userMessageId = retryMessageId || ++sequence.current;
    if (!retryMessageId) setMessages((old) => [...old, { id: userMessageId, role: "user", content: message, mode: messageMode }]);
    else setMessages((old) => old.map((item) => item.id === retryMessageId ? { ...item, failed: false } : item));
    setLoading(true);
    try {
      const data = await sendSecureChatMessage(message, messageMode, request.signal);
      const warnings = chatWarnings(data);
      if (!request.signal.aborted) {
        const persistedId = typeof data.historyId === "string" ? data.historyId : null;
        add({ role: "assistant", content: data.answer, sources: Array.isArray(data.sources) ? data.sources : data.source ? [data.source] : [], security: data.security || null, decision: data.security ? combinedRiskDisplayDecision(data.security) : (data.decision || (warnings.length ? "WARN" : "UNKNOWN")), warnings, mode: messageMode, historyId: persistedId, notPersisted: data.historyId === null });
        if (persistedId) refreshHistory();
      }
    } catch (failure) {
      if (request.signal.aborted) return;
      const outcome = classifyChatFailure(failure);
      if (outcome.kind === "cooldown") {
        const delay = retryAfterDelay(failure.retryAfter);
        if (delay) setRetryAt(Date.now() + delay);
      }
      if (outcome.kind === "session-expired") {
        expire();
      } else if (outcome.kind === "denied") {
        add({ role: "assistant", content: outcome.message, decision: "DENIED", code: failure.code, mode: messageMode });
      } else if (outcome.kind === "blocked") {
        add({ role: "assistant", content: outcome.message, decision: "BLOCKED", code: outcome.code, security: failure.details?.security || null, mode: messageMode });
      } else if (outcome.kind === "inspection-review") {
        add({ role: "assistant", content: outcome.message, decision: "REVIEW", code: outcome.code, security: failure.details?.security || null, mode: messageMode });
      } else if (outcome.kind === "inspection-unavailable") {
        add({ role: "assistant", content: outcome.message, decision: "UNAVAILABLE", code: outcome.code, security: failure.details?.security || null, mode: messageMode });
      } else {
        setMessages((old) => old.map((item) => item.id === userMessageId ? { ...item, failed: true } : item));
        setError(outcome.message);
      }
    } finally {
      if (active.current === request) active.current = null;
      if (!request.signal.aborted && active.current === null) {
        setLoading(false);
        if (permissions.includes("audit.read")) refreshAudit();
      }
    }
  }

 return <div className="mx-auto max-w-5xl"><PageHeader eyebrow="PROTECTED CONVERSATION" title="Secure AI Chat" description="Responses are generated by the backend and restricted to your authenticated access permissions." action={null}/><section className="panel flex min-h-[min(620px,75dvh)] min-w-0 flex-col overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui px-5 py-4"><div className="flex items-center gap-3"><div className="accent-soft rounded-xl p-2.5"><Bot size={21}/></div><div><h3 className="text-sm font-semibold text-main">TrustGate Assistant</h3><p className="text-[10px] text-muted">Backend-secured answers</p></div></div><div className="flex flex-wrap items-center gap-2"><div className="flex items-center gap-2 rounded-full accent-soft px-3 py-2 text-[10px] font-semibold"><ShieldCheck size={13}/> {user ? "AUTHENTICATED SESSION" : sessionError ? "SESSION UNAVAILABLE" : "AUTHENTICATING"}</div><button type="button" disabled={!user || resetting} onClick={() => setHistoryOpen(value=>!value)} aria-expanded={historyOpen} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] text-muted"><Clock3 size={13}/> History</button><button type="button" disabled={!user || resetting} onClick={() => resetChat(false)} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] text-muted"><Plus size={13}/> New Chat</button><button type="button" onClick={() => resetChat(true)} disabled={!user || resetting || !messages.length} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] text-muted disabled:opacity-40"><Trash2 size={13}/> Clear</button></div></div>
 <ChatModeSelector mode={mode} onChange={changeMode} disabled={loading || resetting || Boolean(deletingHistoryId)} generalEnabled={GENERAL_CHAT_MODE_ENABLED}/>
 {historyOpen && <section className="border-b border-ui bg-[var(--panel-2)] p-4" aria-label={`${mode} chat history`}>
   <div className="mb-3 flex items-center justify-between gap-2"><div><h4 className="text-xs font-semibold text-main">{mode === "general" ? "General" : "Enterprise"} chat history</h4><p className="text-[10px] text-muted">Newest first · cursor pagination · server permission checks apply</p></div><button type="button" onClick={()=>refreshHistory()} disabled={historyLoading} className="panel-soft flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] text-muted"><RefreshCw size={12}/> Refresh</button></div>
   {historyLoading && <p role="status" className="text-xs text-muted">Loading history…</p>}
   {historyError && <p role="alert" className="mb-2 text-xs text-red-400">{historyError}</p>}
   {!historyLoading && !historyError && historyItems.length===0 && <p className="text-xs text-muted">No saved conversations for this mode.</p>}
   <div className="max-h-64 space-y-2 overflow-y-auto">{historyItems.map(entry=><article key={entry.id} className="rounded-lg border border-ui bg-[var(--panel)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className="text-[10px] text-muted">{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "Saved conversation"}</p><p className="mt-1 line-clamp-2 text-xs font-semibold text-main">{entry.question}</p><p className="mt-1 line-clamp-2 text-[10px] text-muted">{entry.answer}</p></div><div className="flex shrink-0 gap-1"><button type="button" disabled={loading || resetting} onClick={()=>openHistoryEntry(entry)} className="accent-bg rounded-md px-2 py-1.5 text-[10px] font-semibold text-slate-950">Open</button><button type="button" aria-label={`Delete history entry ${entry.id}`} disabled={deletingHistoryId===entry.id} onClick={()=>removeHistoryEntry(entry.id)} className="rounded-md border border-ui px-2 py-1.5 text-[10px] text-muted disabled:opacity-40"><Trash2 size={12}/></button></div></div></article>)}</div>
   {historyCursor && <button type="button" onClick={loadMoreHistory} disabled={historyLoading} className="panel-soft mt-3 rounded-lg px-3 py-2 text-[10px] disabled:opacity-40">Load more history</button>}
 </section>}
 <div className="flex-1 space-y-4 overflow-y-auto p-4 md:p-6" role="log" aria-label="Chat messages" aria-relevant="additions text">{messages.map(m=><div key={m.id} className={`flex gap-3 ${m.role==="user"?"flex-row-reverse":""}`}><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${m.role==="user"?"accent-soft":"accent-soft"}`}>{m.role==="user"?<User size={17}/>:<Bot size={18}/>}</div><div role={m.decision === "DENIED" || m.decision === "BLOCKED" ? "alert" : undefined} className={`min-w-0 max-w-[85%] rounded-2xl p-3 sm:p-4 ${m.role==="user"?"accent-soft":"panel-soft"}`}>{(m.decision === "DENIED" || m.decision === "BLOCKED") && <p className="mb-1 text-sm font-bold text-red-400">{m.decision === "BLOCKED" ? "Prompt Blocked" : "Access Denied"}</p>}<p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm leading-6 text-main">{m.content}</p>{m.decision&&<div className="mt-3 flex flex-wrap items-center gap-2"><StatusPill value={m.decision}/>{m.code && <span className="text-[10px] text-red-400">{m.code}</span>}{m.risk_level&&<StatusPill value={m.risk_level}/>}{Number.isFinite(m.risk_score)&&<span className="text-[10px] text-muted">Risk {m.risk_score}/100</span>}{m.mode&&<span className="text-[9px] text-subtle">{m.mode}</span>}{m.notPersisted&&<span className="text-[9px] text-subtle">· Not saved to history</span>}</div>}{m.warnings?.map((warning, index) => <p key={warning.stage+"-"+index} className="mt-2 flex items-center gap-1 text-[11px] text-amber-400"><ShieldAlert size={12}/> {warning.stage === "input" ? "Input scanner warning" : "Output scanner warning"}{warning.threats.length ? " · "+warning.threats.join(", ") : ""}</p>)}{m.sources?.length>0&&<SourceCitations sources={m.sources}/>}<CombinedRiskCard security={m.security}/>{m.failed&&<div className="mt-3 flex items-center gap-2"><span className="text-[10px] text-red-400">Not sent</span><button type="button" onClick={()=>submit(m.content,m.id,m.mode)} disabled={loading||resetting||Boolean(retryAt)} className="rounded-lg border border-ui px-2.5 py-1.5 text-[10px] font-semibold text-main disabled:opacity-40">Retry</button></div>}{m.threats?.length>0&&<p className="mt-2 flex items-center gap-1 text-[10px] text-orange-400"><ShieldAlert size={12}/>{m.threats.join(", ")}</p>}</div></div>)}{loading&&<div role="status" className="flex items-center gap-3"><div className="accent-soft rounded-xl p-2"><Bot size={18}/></div><div className="panel-soft flex items-center gap-2 rounded-xl px-4 py-3 text-xs text-muted"><Loader2 size={14} className="animate-spin"/>Checking request…</div></div>}{resetting&&<p role="status" className="text-xs text-muted">Resetting chat context…</p>}<div ref={bottom}/></div>
 <div className="flex flex-wrap gap-2 px-5 pb-3">{(mode === "general" ? generalStarters : enterpriseStarters).map(([label,prompt])=><button key={label} type="button" disabled={!user || loading || resetting || Boolean(retryAt)} onClick={()=>submit(prompt)} className="rounded-full border border-ui px-3 py-2 text-[10px] text-muted hover:border-[var(--accent)] disabled:opacity-40">{label}</button>)}</div>
 {(sessionError || error) && <p role="alert" className="px-5 pb-2 text-xs text-red-400">{sessionError || error}</p>}
 <form onSubmit={e=>{e.preventDefault();submit()}} className="border-t border-ui p-4"><div className="flex items-end gap-2 rounded-2xl border border-ui bg-[var(--input)] p-2"><textarea aria-label="Message" aria-describedby="chat-message-hint" maxLength={500} rows={1} value={value} onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}} disabled={!user || resetting} placeholder={mode === "general" ? "Ask a general AI question… (Enter to send)" : "Ask a secure workspace question… (Enter to send)"} className="max-h-32 min-w-0 flex-1 resize-y bg-transparent px-3 py-2 text-base text-main focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:text-sm placeholder:text-subtle"/><button type="submit" disabled={!user||!value.trim()||loading||resetting||Boolean(retryAt)} aria-label="Send message" className="accent-bg rounded-xl p-3 disabled:opacity-40"><Send size={16}/></button></div><p id="chat-message-hint" className="mt-1 text-right text-xs text-muted">Enter to send. Shift+Enter for a new line. {value.length}/500</p><p className="mt-2 text-center text-[9px] text-subtle"><LockKeyhole size={10} className="mr-1 inline"/>The backend records permission decisions in Firewall Logs. Your request is processed by the configured TrustGate backend.</p></form></section></div>;
}
