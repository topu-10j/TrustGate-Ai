import { Building2, Globe } from "lucide-react";

/** General mode follows the approved mode-aware backend contract; deployments may explicitly disable it. */
export default function ChatModeSelector({ mode, onChange, disabled, generalEnabled = false }) {
  return (
    <div className="border-b border-ui bg-[var(--panel-2)] px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex max-w-full flex-wrap rounded-xl border border-ui bg-[var(--panel)] p-1" role="group" aria-label="Chat mode">
          <button
            type="button"
            disabled={disabled}
            aria-pressed={mode === "enterprise"}
            onClick={() => onChange("enterprise")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${
              mode === "enterprise" ? "accent-bg" : "text-muted hover:text-main"
            }`}
          >
            <Building2 size={13} /> Enterprise Mode
          </button>
          <button
            type="button"
            disabled={disabled || !generalEnabled}
            aria-disabled={disabled || !generalEnabled}
            aria-pressed={mode === "general"}
            title={generalEnabled ? "General AI mode" : "Disabled for this deployment"}
            onClick={() => onChange("general")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition ${mode === "general" ? "accent-bg" : "text-muted hover:text-main"} ${!generalEnabled ? "cursor-not-allowed opacity-45" : ""}`}
          >
            <Globe size={13} /> {generalEnabled ? "General AI Mode" : "General AI Mode (disabled)"}
          </button>
        </div>
        <p className="text-[10px] text-muted" role="status">
          {mode === "general"
            ? "Stateless general AI · no workspace documents or citations · prompts are sent to the configured AI provider after security screening. Do not submit confidential content."
            : "Backend-enforced RBAC & scope retrieval over clean Vault documents."}
        </p>
      </div>
    </div>
  );
}
