"use client";

import { useState } from "react";

interface SyncResult {
  locationId: string;
  status: "ok" | "error";
  message: string;
}

interface SyncProviderButtonProps {
  locationId?: string; // optional: sync a single location, omit for all
}

export default function SyncProviderButton({ locationId }: SyncProviderButtonProps) {
  const [state, setState] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [results, setResults] = useState<SyncResult[]>([]);
  const [syncedUrl, setSyncedUrl] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");

  const handleSync = async () => {
    setState("loading");
    setResults([]);
    setErrorMsg("");

    try {
      const res = await fetch("/api/admin/sync-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(locationId ? { locationId } : {}),
      });

      const data = await res.json();

      if (!res.ok && res.status !== 207) {
        setErrorMsg(data.error || "Sync failed");
        setState("error");
        return;
      }

      setResults(data.results || []);
      setSyncedUrl(data.syncedUrl || "");
      setState(data.success ? "success" : "error");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error");
      setState("error");
    }
  };

  return (
    <div style={{ marginTop: "0.75rem" }}>
      <button
        onClick={handleSync}
        disabled={state === "loading"}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.5rem",
          padding: "0.5rem 1rem",
          borderRadius: "8px",
          border: "1px solid rgba(99, 102, 241, 0.4)",
          background: state === "loading"
            ? "rgba(99, 102, 241, 0.1)"
            : "rgba(99, 102, 241, 0.15)",
          color: "#818cf8",
          fontWeight: 600,
          fontSize: "0.82rem",
          cursor: state === "loading" ? "not-allowed" : "pointer",
          transition: "all 0.2s",
        }}
      >
        <span style={{
          display: "inline-block",
          animation: state === "loading" ? "spin 1s linear infinite" : "none",
        }}>
          🔄
        </span>
        {state === "loading" ? "Syncing..." : "Sync Provider URL"}
      </button>

      {/* Results */}
      {(state === "success" || state === "error") && results.length > 0 && (
        <div style={{ marginTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
          {syncedUrl && (
            <p style={{ fontSize: "0.75rem", color: "#64748b", margin: 0 }}>
              Synced URL: <code style={{ color: "#38bdf8" }}>{syncedUrl}</code>
            </p>
          )}
          {results.map((r) => (
            <div
              key={r.locationId}
              style={{
                fontSize: "0.78rem",
                padding: "0.35rem 0.65rem",
                borderRadius: "6px",
                background: r.status === "ok"
                  ? "rgba(16, 185, 129, 0.08)"
                  : "rgba(239, 68, 68, 0.08)",
                border: `1px solid ${r.status === "ok" ? "rgba(16, 185, 129, 0.2)" : "rgba(239, 68, 68, 0.2)"}`,
                color: r.status === "ok" ? "#10b981" : "#f87171",
              }}
            >
              {r.status === "ok" ? "✅" : "❌"} <code style={{ color: "#94a3b8" }}>{r.locationId}</code> — {r.message}
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <p style={{ fontSize: "0.78rem", color: "#f87171", marginTop: "0.5rem" }}>
          ❌ {errorMsg}
        </p>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
