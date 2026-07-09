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
    <div className="mt-3">
      <button
        onClick={handleSync}
        disabled={state === "loading"}
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-indigo-500/40 font-semibold text-[0.82rem] text-indigo-400 transition-all duration-200 cursor-pointer disabled:cursor-not-allowed ${
          state === "loading"
            ? "bg-indigo-500/10"
            : "bg-indigo-500/15 hover:bg-indigo-500/25"
        }`}
      >
        <span className={state === "loading" ? "animate-spin inline-block" : "inline-block"}>
          🔄
        </span>
        {state === "loading" ? "Syncing..." : "Sync Provider URL"}
      </button>

      {/* Results */}
      {(state === "success" || state === "error") && results.length > 0 && (
        <div className="mt-3 flex flex-col gap-1.5">
          {syncedUrl && (
            <p className="text-xs text-slate-500 m-0">
              Synced URL: <code className="text-sky-400">{syncedUrl}</code>
            </p>
          )}
          {results.map((r) => (
            <div
              key={r.locationId}
              className={`text-[0.78rem] px-2.5 py-1.5 rounded-md border ${
                r.status === "ok"
                  ? "bg-emerald-500/8 border-emerald-500/20 text-emerald-400"
                  : "bg-red-500/8 border-red-500/20 text-red-400"
              }`}
            >
              {r.status === "ok" ? "✅" : "❌"}{" "}
              <code className="text-slate-400">{r.locationId}</code> — {r.message}
            </div>
          ))}
        </div>
      )}

      {errorMsg && (
        <p className="text-[0.78rem] text-red-400 mt-2">❌ {errorMsg}</p>
      )}
    </div>
  );
}
