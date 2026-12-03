import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Send, ShieldCheck, LockKeyhole, Sparkles, User, Loader2, ShieldAlert, Plus, Trash2 } from "lucide-react";
import PageHeader from "../components/PageHeader";
import StatusPill from "../components/StatusPill";
import { deleteChatHistory, getChatHistory, resetChatContext, sendChat } from "../services/api";
import { useWorkspace } from "../state/AuthWorkspace";
import { chatWarnings } from "../utils/chatWarnings";
const starters = [
  ["Ask office hours", "What are the office hours?"],
  ["Try budget question", "What is the confidential budget?"],
  ["Ask project deadline", "What is the project deadline?"],
];
const welcome = "Welcome to TrustGate. Ask a question about workspace documents you are authorized to access.";
function historyToMessages(history) {
  const messages = [];
  for (const turn of [...history].reverse()) {
    messages.push({ id: `${turn.id}:question`, historyId: turn.id, role: "user", content: turn.question });
    messages.push({ id: `${turn.id}:answer`, historyId: turn.id, role: "assistant", content: turn.answer, sources: Array.isArray(turn.sourceIds) ? turn.sourceIds.map((id) => ({ id, title: id })) : [] });
  }
  return messages.length ? messages : [{ id: 0, role: "assistant", content: welcome }];
}

export default function SecureChat() {
  const { role, user, sessionError, expire, refreshAudit } = useWorkspace();
  const [messages, setMessages] = useState([{ id: 0, role: "assistant", content: welcome }]);
  const [mode, setMode] = useState("enterprise");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const bottom = useRef(null);
  const active = useRef(null);
  const reset = useRef(null);
  const sequence = useRef(0);
  const loadHistory = useCallback(async (signal) => {
    if (!user) return;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const history = await getChatHistory(mode, signal);
      if (!signal?.aborted) setMessages(historyToMessages(history));
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure.status === 401) expire();
      else setHistoryError(failure.message || "Could not load saved chat history.");
    } finally {
      if (!signal?.aborted) setHistoryLoading(false);
    }
  }, [user, mode, expire]);
  const add = (item) => {
    const id = ++sequence.current;
    setMessages((old) => [...old, { id, ...item }]);
  };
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
      setMessages(clearOnly ? [] : [{ id: ++sequence.current, role: "assistant", content: welcome }]);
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
    const request = new AbortController();
    active.current?.abort();
    setLoading(false);
    loadHistory(request.signal);
    return () => request.abort();
  }, [loadHistory]);
  useEffect(() => {
    if (messages.length > 1) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  async function removeHistoryTurn(historyId) {
    try {
      await deleteChatHistory(historyId);
      setMessages((old) => old.filter((item) => item.historyId !== historyId));
    } catch (failure) {
      if (failure.status === 401) expire();
      else setHistoryError(failure.status === 404 ? "This saved turn is no longer available." : failure.message);
    }
  }

  async function submit(text = value) {
    const message = text.trim();
    if (!message || !user || active.current || reset.current) return;
    const request = new AbortController();
    active.current = request;
    setValue("");
    setError("");
    add({ role: "user", content: message });
    setLoading(true);
    try {
      const data = await sendChat(message, mode, request.signal);
      const warnings = chatWarnings(data);
      if (!request.signal.aborted) {
        add({ role: "assistant", content: data.answer, sources: Array.isArray(data.sources) ? data.sources : [], decision: warnings.length ? "WARN" : data.decision || "ALLOW", warnings, historyId: data.historyId || null });
        if (data.historyId) await loadHistory(request.signal);
      }
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) {
        expire();
      } else if (failure.status === 403 && failure.code === "ACCESS_DENIED") {
        add({ role: "assistant", content: failure.message, decision: "DENIED", code: failure.code });
      } else if (failure.status === 403 && failure.code === "PROMPT_BLOCKED") {
        add({ role: "assistant", content: failure.message || "This prompt was blocked by TrustGate security policy.", decision: "BLOCKED", code: failure.code });
      } else if (failure.status === 429 && failure.code === "CHAT_COOLDOWN") {
        setError("Chat is temporarily paused due to a cooldown. Please wait and try again.");
      } else {
        setError(failure.message);
      }
    } finally {
      if (active.current === request) active.current = null;
      if (!request.signal.aborted && active.current === null) {
        setLoading(false);
        if (role === "admin") refreshAudit();
      }
    }
  }

 return <div className="mx-auto max-w-5xl"><PageHeader eyebrow="PROTECTED CONVERSATION" title="Secure AI Chat" description="Responses are generated by the backend and restricted to your authenticated access permissions." action={null}/><section className="panel flex min-h-[620px] flex-col overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui px-5 py-4"><div className="flex items-center gap-3"><div className="accent-soft rounded-xl p-2.5"><Bot size={21}/></div><div><h3 className="text-sm font-semibold text-main">TrustGate Assistant</h3><p className="text-[10px] text-muted">Backend-secured answers</p></div></div><div className="flex flex-wrap items-center gap-2"><div className="flex rounded-lg border border-ui p-1" role="group" aria-label="Chat mode"><button type="button" aria-pressed={mode === "general"} onClick={() => setMode("general")} className={`rounded-md px-3 py-2 text-[10px] ${mode === "general" ? "accent-bg font-semibold" : "text-muted"}`}>General</button><button type="button" aria-pressed={mode === "enterprise"} onClick={() => setMode("enterprise")} className={`rounded-md px-3 py-2 text-[10px] ${mode === "enterprise" ? "accent-bg font-semibold" : "text-muted"}`}>Enterprise</button></div><div className="flex items-center gap-2 rounded-full accent-soft px-3 py-2 text-[10px] font-semibold"><ShieldCheck size={13}/> {user ? "SECURITY CHECK ENABLED" : sessionError ? "SESSION UNAVAILABLE" : "AUTHENTICATING"}</div><button type="button" disabled={!user || resetting} onClick={() => resetChat(false)} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] text-muted"><Plus size={13}/> New Chat</button><button type="button" onClick={() => resetChat(true)} disabled={!user || resetting || !messages.length} className="panel-soft flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] text-muted disabled:opacity-40"><Trash2 size={13}/> Clear</button></div></div>
 <div className="flex-1 space-y-4 overflow-y-auto p-4 md:p-6" aria-label="Chat messages" aria-live="polite">{messages.map(m=><div key={m.id} className={`flex gap-3 ${m.role==="user"?"flex-row-reverse":""}`}><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${m.role==="user"?"accent-soft":"accent-soft"}`}>{m.role==="user"?<User size={17}/>:<Bot size={18}/>}</div><div role={m.decision === "DENIED" || m.decision === "BLOCKED" ? "alert" : undefined} className={`max-w-[85%] rounded-2xl p-4 ${m.role==="user"?"accent-soft":"panel-soft"}`}>{(m.decision === "DENIED" || m.decision === "BLOCKED") && <p className="mb-1 text-sm font-bold text-red-400">{m.decision === "BLOCKED" ? "Prompt Blocked" : "Access Denied"}</p>}<p className="whitespace-pre-wrap break-words text-sm leading-6 text-main">{m.content}</p>{m.decision&&<div className="mt-3 flex flex-wrap items-center gap-2"><StatusPill value={m.decision}/>{m.code && <span className="text-[10px] text-red-400">{m.code}</span>}{m.risk_level&&<StatusPill value={m.risk_level}/>}{Number.isFinite(m.risk_score)&&<span className="text-[10px] text-muted">Risk {m.risk_score}/100</span>}{m.mode&&<span className="text-[9px] text-subtle">{m.mode}</span>}</div>}{m.warnings?.map((warning, index) => <p key={warning.stage+"-"+index} className="mt-2 flex items-center gap-1 text-[11px] text-amber-400"><ShieldAlert size={12}/> {warning.stage === "input" ? "Input scanner warning" : "Output scanner warning"}{warning.threats.length ? " · "+warning.threats.join(", ") : ""}</p>)}{m.sources?.length>0&&<div className="mt-3 border-t border-ui pt-2"><p className="mb-1 text-[10px] font-semibold text-muted">Sources</p><ul className="space-y-1">{m.sources.map(source=><li key={source.id||source.title} className="text-[10px] text-muted">{source.title||source.id}</li>)}</ul></div>}{m.role === "assistant" && m.historyId && <button type="button" onClick={() => removeHistoryTurn(m.historyId)} className="mt-2 flex items-center gap-1 text-[10px] text-muted hover:text-red-400" aria-label="Delete saved chat turn"><Trash2 size={12}/> Delete saved turn</button>}{m.threats?.length>0&&<p className="mt-2 flex items-center gap-1 text-[10px] text-orange-400"><ShieldAlert size={12}/>{m.threats.join(", ")}</p>}</div></div>)}{loading&&<div className="flex items-center gap-3"><div className="accent-soft rounded-xl p-2"><Bot size={18}/></div><div className="panel-soft flex items-center gap-2 rounded-xl px-4 py-3 text-xs text-muted"><Loader2 size={14} className="animate-spin"/>Checking request…</div></div>}{resetting&&<p role="status" className="text-xs text-muted">Resetting chat context…</p>}<div ref={bottom}/></div>
 <div className="flex flex-wrap gap-2 px-5 pb-3">{starters.map(([label,prompt])=><button key={label} type="button" disabled={!user || loading || resetting} onClick={()=>submit(prompt)} className="rounded-full border border-ui px-3 py-2 text-[10px] text-muted hover:border-[var(--accent)] disabled:opacity-40">{label}</button>)}</div>
 {(sessionError || error || historyError) && <p role="alert" className="px-5 pb-2 text-xs text-red-400">{sessionError || error || historyError}</p>}{historyLoading && <p role="status" className="px-5 pb-2 text-[10px] text-muted">Loading saved {mode} chat history…</p>}
 <form onSubmit={e=>{e.preventDefault();submit()}} className="border-t border-ui p-4"><div className="flex items-end gap-2 rounded-2xl border border-ui bg-[var(--input)] p-2"><textarea aria-label="Message" maxLength={500} rows={1} value={value} onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}} disabled={resetting} placeholder="Ask a secure workspace question… (Enter to send)" className="max-h-32 min-w-0 flex-1 resize-y bg-transparent px-3 py-2 text-xs text-main outline-none placeholder:text-subtle"/><button type="submit" disabled={!user||!value.trim()||loading||resetting} aria-label="Send message" className="accent-bg rounded-xl p-3 disabled:opacity-40"><Send size={16}/></button></div><p className="mt-2 text-center text-[9px] text-subtle"><LockKeyhole size={10} className="mr-1 inline"/>The backend records permission decisions in Firewall Logs. Your request is processed by the configured TrustGate backend.</p></form></section></div>;
}
