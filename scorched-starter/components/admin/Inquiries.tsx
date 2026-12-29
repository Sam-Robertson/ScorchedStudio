"use client";

// Messages from the group events form and the contact page, at the top of
// /admin/events. Open ones show until someone marks them handled.
import { useEffect, useState } from "react";
import { vulfMono } from "@/app/fonts";
import type { ContactInquiryRecord } from "@/lib/supabase";
import type { LocationFilterValue } from "@/components/admin/LocationFilter";

const STUDIO: Record<string, string> = { orem: "Orem", slc: "SLC" };

function details(q: ContactInquiryRecord) {
  return [
    new Date(q.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
    q.source === "group-events" ? "Group event" : "Contact page",
    q.location && STUDIO[q.location],
    q.group_size && `Group size: ${q.group_size}`,
    q.preferred_date && `Wants ${q.preferred_date}`,
  ].filter(Boolean).join(" · ");
}

export default function Inquiries({ token, location }: { token: string; location: LocationFilterValue }) {
  const [inquiries, setInquiries] = useState<ContactInquiryRecord[] | null>(null);
  const [showHandled, setShowHandled] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/inquiries", { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (r.status === 401) return; // the marketing login sees events, not messages
        if (!r.ok) throw new Error();
        setInquiries(await r.json());
      })
      .catch(() => setError("Could not load inquiries."));
  }, [token]);

  async function setHandled(id: string, handled: boolean) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/inquiries/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ handled }),
      });
      if (!res.ok) throw new Error();
      const saved: ContactInquiryRecord = await res.json();
      setInquiries((prev) => prev?.map((q) => (q.id === id ? saved : q)) ?? null);
    } catch {
      setError("Could not update that inquiry. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (!inquiries) return error ? <p className="mb-6 text-sm text-red-600">{error}</p> : null;

  const here = inquiries.filter((q) => !location || !q.location || q.location === location);
  const open = here.filter((q) => !q.handled_at);
  const shown = showHandled ? here : open;

  return (
    <div className="rounded-2xl border border-black/10 bg-white mb-6 overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-black/8">
        <h2 className="text-sm font-bold">Inquiries{open.length > 0 && ` (${open.length} open)`}</h2>
        {here.length > open.length && (
          <button onClick={() => setShowHandled((v) => !v)} className={`${vulfMono.className} text-xs text-neutral-500 hover:text-neutral-800`}>
            {showHandled ? "Hide handled" : "Show handled"}
          </button>
        )}
      </div>
      {error && <p className="px-5 pt-3 text-sm text-red-600">{error}</p>}
      {shown.length === 0 ? (
        <p className="px-5 py-6 text-sm text-neutral-500">No open inquiries.</p>
      ) : (
        <ul className="divide-y divide-black/5">
          {shown.map((q) => (
            <li key={q.id} className="px-5 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">
                  {q.name} · <a href={`mailto:${q.email}`} className="underline">{q.email}</a>
                  {q.phone && <> · <a href={`tel:${q.phone}`} className="underline">{q.phone}</a></>}
                </p>
                <p className="text-xs text-neutral-500 mt-0.5">{details(q)}</p>
                {!q.email_sent && (
                  <p className="text-xs text-red-600 mt-1">The email for this one failed, so it is not in any inbox.</p>
                )}
                {q.message && <p className="text-sm text-neutral-700 mt-2 whitespace-pre-wrap break-words">{q.message}</p>}
              </div>
              <button
                onClick={() => setHandled(q.id, !q.handled_at)}
                disabled={busyId === q.id}
                className="shrink-0 rounded-lg border border-black/20 px-3 py-2 text-xs hover:bg-neutral-50 disabled:opacity-60"
              >
                {q.handled_at ? "Reopen" : "Mark handled"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
