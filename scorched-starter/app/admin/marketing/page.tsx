"use client";

// Marketing admin: subscribers on one tab, campaigns on the other.
//
// Every send passes through a confirm dialog that states the recipient count
// and the channel, and says plainly when MARKETING_LIVE is off so nobody
// mistakes a suppressed run for a real one.
import { Suspense, useCallback, useEffect, useState } from "react";
import { vulfMono } from "@/app/fonts";
import { getAdminToken } from "@/lib/adminAuth";
import { formatPhoneForDisplay } from "@/lib/marketing/phone";
import { describeSegment } from "@/lib/marketing/segment";
import { validateSmsBody, withStopNotice } from "@/lib/marketing/message-rules";
import { checkSchedule, formatScheduled, isoToLocalInput, localInputToIso } from "@/lib/marketing/schedule";
import { costEstimate, formatUsd } from "@/lib/marketing/sms-segments";
import type {
  CampaignRecord,
  ConsentEventRecord,
  SubscriberRecord,
} from "@/lib/supabase";
import { CalendarClock, Copy, Download, Loader2, Mail, MessageSquare, Pencil, Plus, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import SubscriberHistory from "@/components/admin/marketing/SubscriberHistory";

const inputCls =
  "rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40 w-full";
const labelCls = `${vulfMono.className} block text-xs text-neutral-500 mb-1.5`;
const btnCls = `${vulfMono.className} rounded-lg px-4 py-2 text-xs font-semibold tracking-[0.1em]`;

type Tab = "subscribers" | "campaigns";

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "Content-Type": "application/json",
      Authorization: `Bearer ${getAdminToken() ?? ""}`,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || "Request failed");
  return body;
}

// ── Confirm dialog ───────────────────────────────────────────────────────────

function ConfirmSend({
  campaign,
  recipientCount,
  onCancel,
  onConfirm,
  onSchedule,
  busy,
}: {
  campaign: CampaignRecord;
  recipientCount: number | null;
  onCancel: () => void;
  onConfirm: () => void;
  onSchedule: (scheduledFor: string) => void;
  busy: boolean;
}) {
  // A campaign that already has a time opens on the schedule side, since the
  // likely intent is to move it rather than fire it early.
  const [mode, setMode] = useState<"now" | "later">(campaign.status === "scheduled" ? "later" : "now");
  const [when, setWhen] = useState(isoToLocalInput(campaign.scheduled_for));

  const iso = localInputToIso(when);
  const check = checkSchedule(campaign.status, iso);
  const who = (
    <>
      <strong>{recipientCount === null ? "an unknown number of" : recipientCount}</strong>{" "}
      {recipientCount === 1 ? "person" : "people"} ({describeSegment(campaign.segment)})
    </>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6">
        <h2 className={`${vulfMono.className} text-sm tracking-[0.15em] uppercase mb-4`}>
          {mode === "now" ? "Confirm send" : "Schedule"}
        </h2>

        <div className="flex gap-2 mb-4">
          {(["now", "later"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`${btnCls} ${mode === m ? "bg-neutral-900 text-white" : "border border-black/20 text-neutral-600"}`}
            >
              {m === "now" ? "SEND NOW" : "SCHEDULE"}
            </button>
          ))}
        </div>

        {mode === "now" ? (
          <p className="text-sm text-neutral-700 mb-3">
            You are about to send <strong>{campaign.name}</strong> by{" "}
            <strong>{campaign.channel === "sms" ? "text message" : "email"}</strong> to {who}.
          </p>
        ) : (
          <div className="mb-3">
            <p className="text-sm text-neutral-700 mb-3">
              <strong>{campaign.name}</strong> will go out by{" "}
              <strong>{campaign.channel === "sms" ? "text message" : "email"}</strong> to {who}.
            </p>
            <label className={labelCls}>Send on</label>
            <input
              type="datetime-local"
              className={inputCls}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            <p className="text-xs text-neutral-500 mt-1.5">
              {check.ok
                ? `Goes out ${formatScheduled(iso)} Mountain time. Whoever is subscribed at that moment gets it.`
                : when
                  ? check.error
                  : "Times are Mountain time. It starts within 5 minutes of the time you pick."}
            </p>
          </div>
        )}

        {campaign.channel === "sms" && (
          <p className="text-xs text-neutral-500 mb-3">
            Texts are paced at the configured throughput and pause overnight for quiet hours. You
            can pause the campaign at any time.
          </p>
        )}
        <div className="flex gap-2 justify-end mt-6">
          <button onClick={onCancel} className={`${btnCls} border border-black/20 text-neutral-600`}>
            CANCEL
          </button>
          {mode === "now" ? (
            <button
              onClick={onConfirm}
              disabled={busy}
              className={`${btnCls} bg-[#884A20] text-white disabled:opacity-60`}
            >
              {busy ? "SENDING…" : "SEND"}
            </button>
          ) : (
            <button
              onClick={() => iso && onSchedule(iso)}
              disabled={busy || !check.ok}
              className={`${btnCls} bg-[#884A20] text-white disabled:opacity-60`}
            >
              {busy ? "SAVING…" : "SCHEDULE"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Subscribers ──────────────────────────────────────────────────────────────

function SubscribersTab() {
  const [subscribers, setSubscribers] = useState<SubscriberRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [emailStatus, setEmailStatus] = useState("");
  const [smsStatus, setSmsStatus] = useState("");
  const [tag, setTag] = useState("");
  const [history, setHistory] = useState<{ subscriber: SubscriberRecord; events: ConsentEventRecord[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (emailStatus) params.set("emailStatus", emailStatus);
      if (smsStatus) params.set("smsStatus", smsStatus);
      if (tag) params.set("tag", tag);
      const body = await api(`/api/admin/marketing/subscribers?${params}`);
      setSubscribers(body.subscribers);
      setTotal(body.total ?? body.subscribers.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [q, emailStatus, smsStatus, tag]);

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce the search box
    return () => clearTimeout(t);
  }, [load]);

  async function openHistory(subscriber: SubscriberRecord) {
    try {
      const body = await api(`/api/admin/marketing/consent?subscriberId=${subscriber.id}`);
      setHistory({ subscriber, events: body.events });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history");
    }
  }

  async function unsubscribe(subscriber: SubscriberRecord, channel: "email" | "sms") {
    if (!confirm(`Unsubscribe this person from ${channel}? This is logged as a staff action.`)) return;
    try {
      await api("/api/admin/marketing/subscribers", {
        method: "PATCH",
        body: JSON.stringify({ id: subscriber.id, channel }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  async function exportCsv() {
    const res = await fetch("/api/admin/marketing/export", {
      headers: { Authorization: `Bearer ${getAdminToken() ?? ""}` },
    });
    if (!res.ok) {
      setError("Export failed");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <SubscriberHistory />

      <div className="flex flex-wrap gap-2 mb-4 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className={labelCls}>Search</label>
          <input
            className={inputCls}
            placeholder="Name, email, or phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Email status</label>
          <select className={inputCls} value={emailStatus} onChange={(e) => setEmailStatus(e.target.value)}>
            <option value="">Any</option>
            {["subscribed", "unsubscribed", "bounced", "complained", "none"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>SMS status</label>
          <select className={inputCls} value={smsStatus} onChange={(e) => setSmsStatus(e.target.value)}>
            <option value="">Any</option>
            {["subscribed", "unsubscribed", "invalid", "none"].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Tag</label>
          <input className={inputCls} placeholder="legacy-sms" value={tag} onChange={(e) => setTag(e.target.value)} />
        </div>
        <button onClick={exportCsv} className={`${btnCls} border border-black/20 text-neutral-600 flex items-center gap-1.5`}>
          <Download className="w-3.5 h-3.5" /> CSV
        </button>
      </div>

      {error && <p className="text-sm text-red-500 mb-3">{error}</p>}

      {loading ? (
        <p className="text-sm text-neutral-400 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </p>
      ) : (
        <>
          <p className={`${vulfMono.className} text-xs text-neutral-400 mb-2`}>
            {total > subscribers.length
              ? `Newest ${subscribers.length} of ${total.toLocaleString()} shown. Search to find anyone else.`
              : `${subscribers.length} shown`}
          </p>
          <div className="overflow-x-auto rounded-xl border border-black/10">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left">
                <tr className={`${vulfMono.className} text-xs text-neutral-500`}>
                  <th className="p-3">Person</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">SMS</th>
                  <th className="p-3">Tags</th>
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {subscribers.map((s) => (
                  <tr key={s.id} className="border-t border-black/5">
                    <td className="p-3">
                      <div>{[s.first_name, s.last_name].filter(Boolean).join(" ") || "—"}</div>
                      <div className="text-xs text-neutral-400">{s.email ?? formatPhoneForDisplay(s.phone)}</div>
                    </td>
                    <td className="p-3">
                      <StatusPill status={s.email_status} />
                      {s.email_status === "subscribed" && (
                        <button onClick={() => unsubscribe(s, "email")} className="block text-xs text-neutral-400 underline mt-1">
                          unsubscribe
                        </button>
                      )}
                    </td>
                    <td className="p-3">
                      <StatusPill status={s.sms_status} />
                      {s.sms_status === "subscribed" && (
                        <button onClick={() => unsubscribe(s, "sms")} className="block text-xs text-neutral-400 underline mt-1">
                          unsubscribe
                        </button>
                      )}
                    </td>
                    <td className="p-3 text-xs text-neutral-500">{(s.tags ?? []).join(", ") || "—"}</td>
                    <td className="p-3">
                      <button onClick={() => openHistory(s)} className="text-xs underline text-neutral-500">
                        history
                      </button>
                    </td>
                  </tr>
                ))}
                {subscribers.length === 0 && (
                  <tr><td colSpan={5} className="p-6 text-center text-neutral-400 text-sm">No subscribers match.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {history && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-2xl max-h-[80vh] overflow-y-auto rounded-2xl bg-white p-6">
            <div className="flex justify-between items-start mb-4">
              <h2 className={`${vulfMono.className} text-sm tracking-[0.15em] uppercase`}>
                Consent history
              </h2>
              <button onClick={() => setHistory(null)}><X className="w-4 h-4" /></button>
            </div>
            <p className="text-sm text-neutral-500 mb-4">
              {history.subscriber.email ?? formatPhoneForDisplay(history.subscriber.phone)}
            </p>
            <div className="space-y-3">
              {history.events.map((e) => (
                <div key={e.id} className="rounded-lg border border-black/10 p-3">
                  <div className="flex gap-2 items-center text-xs">
                    <span className={`${vulfMono.className} uppercase`}>{e.channel}</span>
                    <span className={e.action === "opt_in" ? "text-green-600" : "text-red-500"}>
                      {e.action === "opt_in" ? "opted in" : "opted out"}
                    </span>
                    <span className="text-neutral-400">via {e.source}</span>
                    <span className="text-neutral-400 ml-auto">
                      {new Date(e.occurred_at).toLocaleString()}
                    </span>
                  </div>
                  {/* The exact wording shown at the time, which is the whole
                      point of keeping this log. */}
                  <p className="text-xs text-neutral-600 mt-2 italic">{e.consent_text}</p>
                  {e.ip && <p className="text-[11px] text-neutral-400 mt-1">IP {e.ip}</p>}
                </div>
              ))}
              {history.events.length === 0 && (
                <p className="text-sm text-neutral-400">No consent events recorded.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const tone =
    status === "subscribed" ? "bg-green-50 text-green-700"
    : status === "none" ? "bg-neutral-100 text-neutral-500"
    : "bg-red-50 text-red-600";
  return <span className={`${vulfMono.className} inline-block rounded px-2 py-0.5 text-[11px] ${tone}`}>{status}</span>;
}

// ── Campaigns ────────────────────────────────────────────────────────────────

type SmsStats = {
  pending: number; sending: number; sent: number; delivered: number;
  failed: number; skipped: number; total: number; optOutsWithin48h: number;
  estimate: { estimatedDays: number; estimatedCompletion: string | null; perDay: number };
};
type EmailStats = {
  sent: number; delivered: number; opened: number; clicked: number;
  bounced: number; complained: number; failed: number; unsubscribed: number;
};

function CampaignsTab() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [composing, setComposing] = useState(false);
  const [confirming, setConfirming] = useState<CampaignRecord | null>(null);
  // A text campaign being edited in place. Emails edit in the builder page.
  const [editing, setEditing] = useState<CampaignRecord | null>(null);
  const [confirmCount, setConfirmCount] = useState<number | null>(null);
  // A sent email campaign whose send stopped partway. Holds the preview from
  // the server so the confirm can say exactly how many people are affected.
  const [resendFor, setResendFor] = useState<{
    campaign: CampaignRecord;
    audience: number;
    accepted: number;
    missed: number;
  } | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [stats, setStats] = useState<Record<string, { sms?: SmsStats; email?: EmailStats }>>({});
  // Which campaign's test panel is open, and what is typed in it.
  const [testFor, setTestFor] = useState<string | null>(null);
  const [testTo, setTestTo] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [defaults, setDefaults] = useState<{ email: string | null; phone: string | null }>({
    email: null,
    phone: null,
  });

  useEffect(() => {
    // Pre-fills the box with whoever MARKETING_TEST_RECIPIENTS names, so the
    // common case is one click.
    api("/api/admin/marketing/test-recipients")
      .then((b) => setDefaults({ email: b.email ?? null, phone: b.phone ?? null }))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const body = await api("/api/admin/marketing/campaigns");
      setCampaigns(body.campaigns);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function loadStats(c: CampaignRecord) {
    try {
      const body = await api(`/api/admin/marketing/campaigns/${c.id}/stats`);
      setStats((prev) => ({ ...prev, [c.id]: body }));
    } catch { /* stats are decoration; a failure here should not break the list */ }
  }

  async function beginSend(c: CampaignRecord) {
    setConfirming(c);
    setConfirmCount(null);
    try {
      const params = new URLSearchParams({
        countFor: "preview",
        channel: c.channel,
        tags: (c.segment?.tags ?? []).join(","),
        match: c.segment?.match ?? "any",
      });
      const body = await api(`/api/admin/marketing/campaigns?${params}`);
      setConfirmCount(body.count);
    } catch {
      setConfirmCount(null);
    }
  }

  async function doSend() {
    if (!confirming) return;
    setSending(true);
    try {
      const body = await api(`/api/admin/marketing/campaigns/${confirming.id}/send`, { method: "POST" });
      setNotice(
        body.live
          ? confirming.channel === "sms"
            ? `Queued ${body.queued} texts at up to ${body.estimate?.perDay ?? 0} a day, finishing ${
                (body.estimate?.estimatedDays ?? 1) < 0
                  ? "never at the current rate, check SMS_MAX_PER_MINUTE and quiet hours"
                  : (body.estimate?.estimatedDays ?? 1) <= 1
                    ? "today"
                    : `in about ${body.estimate.estimatedDays} days`
              }.`
            : `Sent to ${body.sent} of ${body.attempted}.`
          : "MARKETING_LIVE is off, so nothing was actually sent. The run was logged instead."
      );
      setConfirming(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Send failed");
    } finally {
      setSending(false);
    }
  }

  // Scheduling is a status change, not a send: the 5 minute cron starts the
  // campaign when the time arrives, through the same path SEND uses.
  async function doSchedule(scheduledFor: string) {
    if (!confirming) return;
    setSending(true);
    setError("");
    try {
      const body = await api(`/api/admin/marketing/campaigns/${confirming.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "scheduled", scheduledFor }),
      });
      setNotice(`"${confirming.name}" will go out ${formatScheduled(body.campaign.scheduled_for)}.`);
      setConfirming(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule");
    } finally {
      setSending(false);
    }
  }

  async function previewResend(c: CampaignRecord) {
    setError("");
    setNotice("");
    setResendBusy(true);
    try {
      const body = await api(`/api/admin/marketing/campaigns/${c.id}/resend-missed`);
      setResendFor({ campaign: c, audience: body.audience, accepted: body.accepted, missed: body.missed });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check this campaign");
    } finally {
      setResendBusy(false);
    }
  }

  async function doResend() {
    if (!resendFor) return;
    setResendBusy(true);
    try {
      const body = await api(`/api/admin/marketing/campaigns/${resendFor.campaign.id}/resend-missed`, {
        method: "POST",
      });
      setNotice(
        body.live
          ? `Sent to ${body.sent} of the ${body.missed} people who had not received it${body.failed ? `, ${body.failed} failed` : ""}.`
          : "MARKETING_LIVE is off, so nothing was actually sent. The run was logged instead."
      );
      setResendFor(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Resend failed");
    } finally {
      setResendBusy(false);
    }
  }

  async function duplicate(c: CampaignRecord) {
    try {
      const body = await api(`/api/admin/marketing/campaigns/${c.id}/duplicate`, { method: "POST" });
      // An email copy opens straight in the builder, which is where it would
      // be edited anyway. A text copy just appears in the list.
      if (c.channel === "email") router.push(`/admin/marketing/campaigns/${body.campaign.id}`);
      else load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not duplicate");
    }
  }

  async function setStatus(c: CampaignRecord, status: string) {
    try {
      await api(`/api/admin/marketing/campaigns/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  function openTest(c: CampaignRecord) {
    setError("");
    setNotice("");
    setTestFor(c.id);
    setTestTo((c.channel === "email" ? defaults.email : defaults.phone) ?? "");
  }

  async function sendTest(c: CampaignRecord) {
    if (!testTo.trim()) return;
    setTestBusy(true);
    setError("");
    try {
      const body = await api(`/api/admin/marketing/campaigns/${c.id}/test`, {
        method: "POST",
        body: JSON.stringify({ to: testTo.trim() }),
      });
      setNotice(
        body.suppressed
          ? `Nothing was sent. ${testTo.trim()} is not in MARKETING_TEST_RECIPIENTS, and MARKETING_LIVE is off.`
          : `Test sent to ${testTo.trim()}. Check it before sending the real thing.`
      );
      setTestFor(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test failed");
    } finally {
      setTestBusy(false);
    }
  }

  return (
    <div>
      {error && <p className="text-sm text-red-500 mb-3">{error}</p>}
      {notice && (
        <div className="mb-3 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
          {notice}
        </div>
      )}

      <button
        onClick={() => setComposing(true)}
        className={`${btnCls} bg-[#884A20] text-white flex items-center gap-1.5 mb-4`}
      >
        <Plus className="w-3.5 h-3.5" /> NEW CAMPAIGN
      </button>

      <div className="space-y-3">
        {campaigns.map((c) => (
          <div key={c.id} className="rounded-xl border border-black/10 p-4">
            <div className="flex items-start gap-3">
              {c.channel === "sms" ? <MessageSquare className="w-4 h-4 mt-1" /> : <Mail className="w-4 h-4 mt-1" />}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <strong className="text-sm">{c.name}</strong>
                  <span className={`${vulfMono.className} text-[11px] rounded px-2 py-0.5 bg-neutral-100 text-neutral-600`}>
                    {c.status}
                  </span>
                  {c.status === "scheduled" && c.scheduled_for && (
                    <span className="text-xs text-neutral-500 flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5" /> {formatScheduled(c.scheduled_for)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500 mt-1">{describeSegment(c.segment)}</p>
                <p className="text-sm text-neutral-600 mt-2 whitespace-pre-wrap">{c.body}</p>
              </div>
            </div>

            <div className="flex gap-2 mt-3 flex-wrap">
              {["draft", "scheduled", "paused"].includes(c.status) && (
                <button onClick={() => beginSend(c)} className={`${btnCls} bg-[#884A20] text-white`}>
                  {c.status === "paused" ? "RESUME" : c.status === "scheduled" ? "SEND NOW / RESCHEDULE" : "SEND"}
                </button>
              )}
              {c.status === "scheduled" && (
                <button onClick={() => setStatus(c, "draft")} className={`${btnCls} border border-black/20 text-neutral-600`}>
                  UNSCHEDULE
                </button>
              )}
              {c.status === "sending" && (
                <button onClick={() => setStatus(c, "paused")} className={`${btnCls} border border-black/20 text-neutral-600`}>
                  PAUSE
                </button>
              )}
              {["sending", "paused"].includes(c.status) && (
                <button onClick={() => setStatus(c, "cancelled")} className={`${btnCls} border border-red-200 text-red-600`}>
                  CANCEL
                </button>
              )}
              {/* A text has no builder page, so it is edited in the same
                  modal that created it. Content locks once sending starts,
                  which is the same rule the update route enforces. */}
              {c.channel === "sms" && ["draft", "scheduled"].includes(c.status) && (
                <button
                  onClick={() => setEditing(c)}
                  className={`${btnCls} border border-black/20 text-neutral-600 flex items-center gap-1.5`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  EDIT
                </button>
              )}
              {c.channel === "email" && (
                <button
                  onClick={() => router.push(`/admin/marketing/campaigns/${c.id}`)}
                  className={`${btnCls} border border-black/20 text-neutral-600 flex items-center gap-1.5`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {["draft", "scheduled"].includes(c.status) ? "EDIT" : "VIEW"}
                </button>
              )}
              {c.channel === "email" && c.status === "sent" && (
                <button
                  onClick={() => previewResend(c)}
                  disabled={resendBusy}
                  className={`${btnCls} border border-black/20 text-neutral-600 disabled:opacity-50`}
                  title="Send to anyone in the audience who never received this"
                >
                  SEND TO MISSED
                </button>
              )}
              <button
                onClick={() => duplicate(c)}
                className={`${btnCls} border border-black/20 text-neutral-600 flex items-center gap-1.5`}
              >
                <Copy className="w-3.5 h-3.5" /> DUPLICATE
              </button>
              <button
                onClick={() => (testFor === c.id ? setTestFor(null) : openTest(c))}
                className={`${btnCls} border border-black/20 text-neutral-600`}
              >
                TEST SEND
              </button>
              <button onClick={() => loadStats(c)} className={`${btnCls} border border-black/20 text-neutral-600`}>
                STATS
              </button>
            </div>

            {testFor === c.id && (
              <div className="mt-3 rounded-lg border border-black/10 bg-neutral-50 p-3">
                <label className={labelCls}>
                  Send a copy of this {c.channel === "email" ? "email" : "text"} to
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    className={`${inputCls} flex-1 min-w-[200px]`}
                    placeholder={c.channel === "email" ? "you@example.com" : "(801) 555-0123"}
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && sendTest(c)}
                  />
                  <button
                    onClick={() => sendTest(c)}
                    disabled={testBusy || !testTo.trim()}
                    className={`${btnCls} bg-[#884A20] text-white disabled:opacity-40`}
                  >
                    {testBusy ? "SENDING…" : "SEND TEST"}
                  </button>
                </div>
                <p className="text-xs text-neutral-500 mt-2">
                  Goes to this one address only, using the same template and the same opt-out
                  footer as the real send. Recipients on MARKETING_TEST_RECIPIENTS receive it even
                  while MARKETING_LIVE is off; anyone else is logged and not sent.
                </p>
              </div>
            )}

            {stats[c.id]?.sms && (
              <div className="mt-3 text-xs text-neutral-600 grid grid-cols-3 md:grid-cols-7 gap-2">
                {(["pending", "sent", "delivered", "failed", "skipped"] as const).map((k) => (
                  <div key={k}><div className="text-neutral-400">{k}</div><div>{stats[c.id].sms![k]}</div></div>
                ))}
                <div><div className="text-neutral-400">opt-outs 48h</div><div>{stats[c.id].sms!.optOutsWithin48h}</div></div>
                <div>
                  <div className="text-neutral-400">finishes in</div>
                  <div>
                    {stats[c.id].sms!.estimate.estimatedDays < 0
                      ? "never at this rate"
                      : stats[c.id].sms!.estimate.estimatedDays <= 1
                        ? "today"
                        : `${stats[c.id].sms!.estimate.estimatedDays} days`}
                  </div>
                </div>
              </div>
            )}
            {stats[c.id]?.email && (
              <div className="mt-3 text-xs text-neutral-600 grid grid-cols-4 md:grid-cols-8 gap-2">
                {(["sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "unsubscribed"] as const).map((k) => (
                  <div key={k}><div className="text-neutral-400">{k}</div><div>{stats[c.id].email![k]}</div></div>
                ))}
              </div>
            )}
          </div>
        ))}
        {campaigns.length === 0 && <p className="text-sm text-neutral-400">No campaigns yet.</p>}
      </div>

      {composing && <Composer onClose={() => setComposing(false)} onSaved={() => { setComposing(false); load(); }} />}
      {editing && <Composer campaign={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}

      {resendFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h2 className={`${vulfMono.className} text-sm tracking-[0.15em] uppercase mb-4`}>
              Send to missed
            </h2>
            {resendFor.missed === 0 ? (
              <p className="text-sm text-neutral-700 mb-3">
                Everyone in the audience for <strong>{resendFor.campaign.name}</strong> already
                received it ({resendFor.accepted} of {resendFor.audience}). Nothing to send.
              </p>
            ) : (
              <p className="text-sm text-neutral-700 mb-3">
                <strong>{resendFor.campaign.name}</strong> reached{" "}
                <strong>{resendFor.accepted}</strong> of the {resendFor.audience} people currently
                subscribed. Send it now to the <strong>{resendFor.missed}</strong> who never got it?
                Nobody who already received it will get it again.
              </p>
            )}
            <div className="flex gap-2 justify-end mt-6">
              <button onClick={() => setResendFor(null)} className={`${btnCls} border border-black/20 text-neutral-600`}>
                {resendFor.missed === 0 ? "CLOSE" : "CANCEL"}
              </button>
              {resendFor.missed > 0 && (
                <button
                  onClick={doResend}
                  disabled={resendBusy}
                  className={`${btnCls} bg-[#884A20] text-white disabled:opacity-60`}
                >
                  {resendBusy ? "SENDING…" : `SEND TO ${resendFor.missed}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirming && (
        <ConfirmSend
          campaign={confirming}
          recipientCount={confirmCount}
          busy={sending}
          onCancel={() => setConfirming(null)}
          onConfirm={doSend}
          onSchedule={doSchedule}
        />
      )}
    </div>
  );
}

// ── Composer ─────────────────────────────────────────────────────────────────

// With `campaign` set the modal edits that text campaign in place instead of
// creating one. Only texts come through here: an email draft is created here
// but written in the builder page, which is also where it is edited.
function Composer({
  onClose,
  onSaved,
  campaign,
}: {
  onClose: () => void;
  onSaved: () => void;
  campaign?: CampaignRecord;
}) {
  const router = useRouter();
  const [channel, setChannel] = useState<"email" | "sms">(campaign?.channel ?? "email");
  const [name, setName] = useState(campaign?.name ?? "");
  const [body, setBody] = useState(campaign?.body ?? "");
  const [tags, setTags] = useState((campaign?.segment?.tags ?? []).join(", "));
  const [match, setMatch] = useState<"any" | "all">(campaign?.segment?.match ?? "any");
  const [count, setCount] = useState<number | null>(null);
  const [costPerSegment, setCostPerSegment] = useState(0.004);
  const [mediaUrl, setMediaUrl] = useState(campaign?.media_url ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Live recipient count, refreshed as the segment is edited.
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ countFor: "preview", channel, tags, match });
        const body = await api(`/api/admin/marketing/campaigns?${params}`);
        setCount(body.count);
        if (typeof body.costPerSegment === "number") setCostPerSegment(body.costPerSegment);
      } catch {
        setCount(null);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [channel, tags, match]);

  const issues = channel === "sms" ? validateSmsBody(body) : [];
  const finalBody = channel === "sms" ? withStopNotice(body) : body;
  // Costed against the message that actually goes out, which includes the
  // auto-appended opt-out notice.
  const cost = channel === "sms" ? costEstimate(finalBody, costPerSegment, count ?? 0) : null;

  async function save() {
    setSaving(true);
    setError("");
    try {
      if (campaign) {
        await api(`/api/admin/marketing/campaigns/${campaign.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name,
            body,
            mediaUrl: mediaUrl.trim(),
            segment: { tags: tags.split(",").map((t) => t.trim()).filter(Boolean), match },
          }),
        });
        onSaved();
        return;
      }

      const created = await api("/api/admin/marketing/campaigns", {
        method: "POST",
        body: JSON.stringify({
          channel,
          name,
          body,
          // An email starts as an empty block document and is written in the
          // builder. Sending this key is what tells the route to take the
          // block path; SMS still posts a body and passes carrier validation.
          ...(channel === "email" ? { blocks: [], design: {} } : {}),
          mediaUrl: mediaUrl.trim() || undefined,
          segment: { tags: tags.split(",").map((t) => t.trim()).filter(Boolean), match },
        }),
      });

      if (channel === "email") {
        router.push(`/admin/marketing/campaigns/${created.campaign.id}`);
        return;
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 my-8">
        <div className="flex justify-between items-start mb-4">
          <h2 className={`${vulfMono.className} text-sm tracking-[0.15em] uppercase`}>
            {campaign ? "Edit text" : "New campaign"}
          </h2>
          <button onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="space-y-3">
          {!campaign && (
            <div>
              <label className={labelCls}>Channel</label>
              <select className={inputCls} value={channel} onChange={(e) => setChannel(e.target.value as "email" | "sms")}>
                <option value="email">Email</option>
                <option value="sms">Text message</option>
              </select>
            </div>
          )}

          <div>
            <label className={labelCls}>Internal name</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          {channel === "email" && (
            <p className="text-xs text-neutral-500 bg-neutral-50 rounded-lg p-3">
              The subject line and the email itself are written in the builder, which opens as soon
              as this draft is created.
            </p>
          )}

          <div className={channel === "email" ? "hidden" : undefined}>
            <label className={labelCls}>
              Message {channel === "sms" && <span className="text-neutral-400">(markdown not supported in texts)</span>}
            </label>
            <textarea className={`${inputCls} min-h-[120px]`} value={body} onChange={(e) => setBody(e.target.value)} />
            {channel === "sms" && cost && (
              <div className="mt-1 space-y-1">
                <p className={`${vulfMono.className} text-xs ${cost.segments > 1 ? "text-amber-600" : "text-neutral-400"}`}>
                  {cost.units} {cost.encoding === "UCS-2" ? "UCS-2 units" : "GSM-7 characters"}
                  {" · "}
                  {cost.segments} segment{cost.segments === 1 ? "" : "s"}
                  {" · "}
                  limit {cost.encoding === "UCS-2" ? "70/67" : "160/153"}
                </p>

                {/* Shows exactly what will go out, including the opt-out
                    notice that gets appended automatically. */}
                {body.trim() && (
                  <p className="text-xs text-neutral-500 bg-neutral-50 rounded p-2 whitespace-pre-wrap">
                    {finalBody}
                  </p>
                )}

                {issues.map((i, idx) => (
                  <p key={idx} className={`text-xs ${i.level === "error" ? "text-red-500" : "text-amber-600"}`}>
                    {i.message}
                  </p>
                ))}

                {count !== null && count > 0 && cost.segments > 0 && (
                  <p className={`${vulfMono.className} text-xs text-neutral-500`}>
                    Estimated cost {formatUsd(cost.total)} ({formatUsd(cost.perMessage)} x {count} recipients)
                  </p>
                )}
              </div>
            )}

            {channel === "sms" && (
              <div className="mt-3">
                <label className={labelCls}>Image URL (optional, sends as MMS)</label>
                <input
                  className={inputCls}
                  placeholder="https://scorchedstudio.com/images/promo.jpg"
                  value={mediaUrl}
                  onChange={(e) => setMediaUrl(e.target.value)}
                />
                {mediaUrl.trim() && (
                  <p className="text-xs text-amber-600 mt-1">
                    Adding an image makes this an MMS, which bills at a higher per-message rate than
                    SMS and is not covered by the estimate above. Keep the file under 1 MB.
                  </p>
                )}
              </div>
            )}
          </div>

          <div>
            <label className={labelCls}>Segment tags (comma separated, blank means everyone)</label>
            <input className={inputCls} placeholder="legacy-sms, orem" value={tags} onChange={(e) => setTags(e.target.value)} />
          </div>

          <div>
            <label className={labelCls}>Match</label>
            <select className={inputCls} value={match} onChange={(e) => setMatch(e.target.value as "any" | "all")}>
              <option value="any">Any of these tags</option>
              <option value="all">All of these tags</option>
            </select>
          </div>

          <p className={`${vulfMono.className} text-xs text-neutral-500`}>
            {count === null ? "Counting…" : `${count} recipient(s) match right now`}
          </p>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>

        <div className="flex gap-2 justify-end mt-6">
          <button onClick={onClose} className={`${btnCls} border border-black/20 text-neutral-600`}>CANCEL</button>
          <button
            onClick={save}
            disabled={saving || issues.some((i) => i.level === "error")}
            className={`${btnCls} bg-[#884A20] text-white disabled:opacity-60`}
          >
            {saving ? "SAVING…" : campaign ? "SAVE CHANGES" : channel === "email" ? "OPEN THE BUILDER" : "SAVE DRAFT"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

// The tab lives in the URL (?tab=campaigns) so the campaign builder can send
// you back to the list you came from. A local useState would reset to
// subscribers on every return, which is never where you were.
function MarketingAdmin() {
  const router = useRouter();
  const params = useSearchParams();
  const tab: Tab = params.get("tab") === "campaigns" ? "campaigns" : "subscribers";
  const setTab = (t: Tab) =>
    router.replace(t === "subscribers" ? "/admin/marketing" : `/admin/marketing?tab=${t}`);

  return (
    <div className="p-6">
      <h1 className={`${vulfMono.className} text-lg tracking-[0.15em] uppercase mb-6`}>Emails &amp; texts</h1>

      <div className="flex gap-2 mb-6">
        {(["subscribers", "campaigns"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`${btnCls} ${tab === t ? "bg-[#884A20] text-white" : "border border-black/20 text-neutral-600"}`}
          >
            {t.toUpperCase()}
          </button>
        ))}
      </div>

      {tab === "subscribers" ? <SubscribersTab /> : <CampaignsTab />}
    </div>
  );
}

// useSearchParams needs a Suspense boundary above it or the build bails out of
// static rendering for the whole page.
export default function MarketingAdminPage() {
  return (
    <Suspense fallback={null}>
      <MarketingAdmin />
    </Suspense>
  );
}
