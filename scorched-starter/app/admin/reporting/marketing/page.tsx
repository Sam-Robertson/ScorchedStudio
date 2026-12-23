"use client";

// Marketing report: ad spend against the bookings social media brings in.
// Built for the social media manager's login (role "marketing") and open to
// the full admin. Data is aggregates only, from /api/admin/reporting/marketing.

import { useEffect, useMemo, useState } from "react";
import { vulfMono } from "@/app/fonts";
import { useAdminSession } from "@/lib/adminSession";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MarketingMonth, MarketingReport } from "@/lib/marketing-report";
import { ReportPage, tooltipStyle } from "@/components/admin/reporting/ui";

// Categorical slots 1 and 2 of the validated chart palette.
const BLUE = "#257de0";
const ORANGE = "#f47230";
const TEAL = "#1a9e8f";
const MUTED = "var(--admin-muted, #9ca3af)";
const GRID = "var(--admin-grid, #f0f0f0)";

const RANGES = [3, 6, 12] as const;
const LOCATIONS = [
  { key: "all", label: "All studios" },
  { key: "orem", label: "Orem" },
  { key: "slc", label: "Salt Lake City" },
] as const;

// Which bookings the page counts against ad spend. "said" is what the customer
// picked on the booking form; "links" and "ads" are measured from the link the
// booking arrived through, which only exists from report.linksFrom on (null
// before that).
const BASES = [
  { key: "all", chip: "All bookings", tile: "All bookings", column: "All bookings" },
  { key: "said", chip: "Said social media", tile: "Bookings that said Instagram, Facebook or TikTok", column: "Said social media" },
  { key: "links", chip: "Tapped a social link", tile: "Bookings through a social link", column: "Social links" },
  { key: "ads", chip: "Tapped an ad", tile: "Bookings through an ad link", column: "Ad links" },
] as const;
type Basis = (typeof BASES)[number]["key"];

function counted(m: MarketingMonth, basis: Basis): { bookings: number; guests: number } | null {
  if (basis === "all") return { bookings: m.bookings, guests: m.guests };
  if (basis === "said") return { bookings: m.social.bookings, guests: m.social.guests };
  if (!m.links) return null;
  return basis === "links" ? m.links : { bookings: m.paidClicks, guests: m.paidGuests };
}

const AD_LINK_TAGS = "utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}";

const money0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-US");
function monthLabel(key: string, long = false) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" });
}

export default function MarketingReportPage() {
  const { token } = useAdminSession();
  const [months, setMonths] = useState<(typeof RANGES)[number]>(6);
  const [location, setLocation] = useState<(typeof LOCATIONS)[number]["key"]>("all");
  const [basis, setBasis] = useState<Basis>("said");
  const [report, setReport] = useState<MarketingReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ months: String(months) });
    if (location !== "all") qs.set("location", location);
    fetch(`/api/admin/reporting/marketing?${qs}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load the report"))))
      .then((data: MarketingReport) => { if (!cancelled) { setReport(data); setError(null); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, months, location]);

  const totals = useMemo(() => {
    if (!report) return null;
    const t = { meta: 0, tiktok: 0, spend: 0, bookings: 0, social: 0, socialGuests: 0, instagram: 0, facebook: 0, tiktokBookings: 0, paidClicks: 0, linkInBio: 0 };
    for (const m of report.months) {
      t.meta += m.spend.meta; t.tiktok += m.spend.tiktok; t.spend += m.spend.total;
      t.bookings += m.bookings; t.social += m.social.bookings; t.socialGuests += m.social.guests;
      t.instagram += m.social.instagram; t.facebook += m.social.facebook; t.tiktokBookings += m.social.tiktok;
      t.paidClicks += m.paidClicks; t.linkInBio += m.linkInBio;
    }
    return t;
  }, [report]);

  // The selected count, over the months that have it, with the ad spend of
  // those same months so spend per booking compares like with like.
  const picked = useMemo(() => {
    if (!report) return null;
    const p = { bookings: 0, guests: 0, spend: 0, monthsCounted: 0 };
    for (const m of report.months) {
      const c = counted(m, basis);
      if (!c) continue;
      p.bookings += c.bookings; p.guests += c.guests; p.spend += m.spend.total; p.monthsCounted += 1;
    }
    return p;
  }, [report, basis]);
  const base = BASES.find((b) => b.key === basis)!;
  const linksSince = report ? new Date(`${report.linksFrom}T12:00:00Z`).toLocaleString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : "";

  const chartData = useMemo(() => (report?.months ?? []).map((m) => ({
    label: monthLabel(m.month) + (m.partial ? "*" : ""),
    Meta: m.spend.meta, TikTok: m.spend.tiktok,
    Instagram: m.social.instagram, Facebook: m.social.facebook, "TikTok bookings": m.social.tiktok,
    Bookings: counted(m, basis)?.bookings ?? 0,
  })), [report, basis]);

  const price = report?.pricePerGuest ?? null;
  const pickedValue = picked && price != null && picked.bookings > 0 ? picked.guests * price : null;

  return (
    <ReportPage
      title="Marketing"
      intro="Ad spend on Meta and TikTok next to the bookings that came from social media, and what ad visitors do on the website. Bookings are confirmed online bookings, counted in the month they were made."
    >

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        {RANGES.map((r) => (
          <Chip key={r} active={months === r} onClick={() => setMonths(r)}>{`${r} months`}</Chip>
        ))}
        <span className="w-px h-5 bg-black/10 mx-1" />
        {LOCATIONS.map((l) => (
          <Chip key={l.key} active={location === l.key} onClick={() => setLocation(l.key)}>{l.label}</Chip>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        <span className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-400 mr-1`}>Count bookings as</span>
        {BASES.map((b) => (
          <Chip key={b.key} active={basis === b.key} onClick={() => setBasis(b.key)}>{b.chip}</Chip>
        ))}
      </div>

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
      {loading && !report && <p className={`${vulfMono.className} text-xs text-neutral-400`}>Loading…</p>}

      {report && totals && picked && (
        <div className={loading ? "opacity-60 transition-opacity" : ""}>
          {/* Headline numbers */}
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-6">
            <Tile
              label="Ad spend"
              value={money0(totals.spend)}
              sub={`Meta ${money0(totals.meta)} · TikTok ${money0(totals.tiktok)}`}
            />
            <Tile
              label={base.tile}
              value={picked.monthsCounted > 0 ? num(picked.bookings) : "--"}
              sub={
                basis === "all" ? "every confirmed online booking, however the customer found us"
                : basis === "said" ? `picked Instagram (${num(totals.instagram)}), Facebook (${num(totals.facebook)}) or TikTok (${num(totals.tiktokBookings)}) on the booking form, of ${num(totals.bookings)} total`
                : picked.monthsCounted === 0 ? `bookings only started saving their link on ${linksSince}`
                : basis === "links" ? `tapped a link on Instagram, Facebook or TikTok before booking, ads and bio link together, since ${linksSince}`
                : `tapped a tagged ad before booking, since ${linksSince}`
              }
            />
            <Tile
              label="Ad spend per booking"
              value={picked.bookings > 0 && picked.spend > 0 ? money2(picked.spend / picked.bookings) : "--"}
              sub={
                basis === "all" ? "spread over every booking, most of which ads did not bring"
                : basis === "said" ? "includes organic followers, so the true cost per ad booking is higher"
                : basis === "links" ? `${money0(picked.spend)} of ads since ${linksSince.split(" ")[0]}, over bookings from any social link, including the unpaid bio link`
                : picked.bookings > 0 ? `${money0(picked.spend)} of ads since ${linksSince.split(" ")[0]}, over bookings the ads can be shown to have brought`
                : "no booking has come through a tagged ad link yet"
              }
            />
            <Tile
              label="Est. value of these bookings"
              value={pickedValue == null ? "--" : money0(pickedValue)}
              sub={price == null ? "no online prepayments to price from" : pickedValue == null ? "no bookings counted this way yet" : `${num(picked.guests)} guests at ${money2(price)} each${picked.spend > 0 ? `, ${money2(pickedValue / picked.spend)} per $1 of ads` : ""}`}
            />
          </div>

          {/* Ad tracking status */}
          <div className="rounded-xl border border-black/10 bg-white p-4 mb-6 text-sm">
            <p className="font-semibold text-neutral-900">
              {totals.paidClicks > 0
                ? `${num(totals.paidClicks)} booking${totals.paidClicks === 1 ? "" : "s"} came through a tagged ad link`
                : `No booking has come through an ad link since ${linksSince}`}
            </p>
            <p className="text-neutral-600 mt-1 max-w-3xl">
              {totals.linkInBio > 0 && `${num(totals.linkInBio)} came through the Instagram bio link, which is organic, not paid. `}
Meta already marks ad visits as paid, so this is a real count, not missing tracking.
              To also see which campaign and ad each booking came from, add these URL parameters to every Meta ad (Ads Manager, ad level,
              Tracking, URL parameters). The site saves them with the booking.
            </p>
            <code className="block mt-2 text-xs bg-neutral-50 border border-black/10 rounded-lg px-3 py-2 overflow-x-auto whitespace-nowrap">
              {AD_LINK_TAGS}
            </code>
            <p className="text-xs text-neutral-500 mt-2">For TikTok ads use utm_source=tiktok with the same medium.</p>
          </div>

          {report.web && <AdVisits web={report.web} />}
          {report.adLanding && report.adLanding.length > 0 && <AdLanding pages={report.adLanding} />}

          {/* Charts */}
          <div className="grid gap-4 lg:grid-cols-2 mb-6">
            <ChartCard title="Ad spend by month">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={48} tickFormatter={(v) => money0(v)} />
                  <Tooltip {...tooltipStyle} formatter={(v) => money2(Number(v))} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Meta" stackId="s" fill={BLUE} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                  <Bar dataKey="TikTok" stackId="s" fill={ORANGE} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title={`${base.tile} by month`}>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                  <Tooltip {...tooltipStyle} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  {basis === "said" ? (
                    <>
                      <Bar dataKey="Instagram" stackId="b" fill={BLUE} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                      <Bar dataKey="Facebook" stackId="b" fill={TEAL} stroke="#fff" strokeWidth={1} maxBarSize={36} />
                      <Bar dataKey="TikTok bookings" name="TikTok" stackId="b" fill={ORANGE} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </>
                  ) : (
                    <Bar dataKey="Bookings" name={base.column} fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* Month table */}
          <div className="rounded-xl border border-black/10 bg-white overflow-x-auto mb-6">
            <table className="w-full text-sm">
              <thead>
                <tr className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-400 text-right`}>
                  <th className="text-left font-normal px-4 py-3">Month</th>
                  <th className="font-normal px-3 py-3">Meta</th>
                  <th className="font-normal px-3 py-3">TikTok</th>
                  {BASES.map((b) => (
                    <th key={b.key} className={`font-normal px-3 py-3 ${b.key === basis ? "text-neutral-900" : ""}`}>{b.column}</th>
                  ))}
                  <th className="font-normal px-4 py-3">Spend per booking</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...report.months].reverse().map((m) => (
                  <tr key={m.month} className="border-t border-black/5 text-right">
                    <td className="text-left px-4 py-2.5 text-neutral-900">
                      {monthLabel(m.month, true)}{m.partial && <span className="text-neutral-400"> (so far)</span>}
                    </td>
                    <td className="px-3 py-2.5">{money0(m.spend.meta)}</td>
                    <td className="px-3 py-2.5">{money0(m.spend.tiktok)}</td>
                    {BASES.map((b) => {
                      const c = counted(m, b.key);
                      return <td key={b.key} className={`px-3 py-2.5 ${b.key === basis ? "font-semibold text-neutral-900" : ""}`}>{c ? num(c.bookings) : "--"}</td>;
                    })}
                    <td className="px-4 py-2.5">{(() => {
                      const c = counted(m, basis);
                      return c && c.bookings > 0 && m.spend.total > 0 ? money2(m.spend.total / c.bookings) : "--";
                    })()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Sources */}
          <div className="rounded-xl border border-black/10 bg-white mb-4">
            <p className="font-semibold text-sm px-4 pt-4">How customers heard about us</p>
            <p className="text-xs text-neutral-500 px-4 mt-1">What customers picked on the booking form, across the selected months.</p>
            <div className="px-4 py-3 space-y-2">
              {report.sources.map((s) => {
                const share = totals.bookings > 0 ? s.bookings / totals.bookings : 0;
                return (
                  <div key={s.source} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-sm">
                    <span className="truncate text-neutral-800">{s.source}</span>
                    <span className="h-2 rounded-full bg-neutral-100 overflow-hidden">
                      <span className="block h-full rounded-full" style={{ width: `${share * 100}%`, background: BLUE }} />
                    </span>
                    <span className="tabular-nums text-neutral-600 text-right w-28">
                      {num(s.bookings)} · {Math.round(share * 100)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Links */}
          <div className="rounded-xl border border-black/10 bg-white mb-4">
            <p className="font-semibold text-sm px-4 pt-4">Links bookings came through</p>
            <p className="text-xs text-neutral-500 px-4 mt-1">
              The last tagged link the customer tapped in the 30 days before booking, saved since {linksSince}. Most bookings carry no link at all.
            </p>
            <div className="px-4 py-3 space-y-2">
              {report.linkSources.length === 0 && <p className="text-sm text-neutral-500">No booking in this range came through a tagged link.</p>}
              {report.linkSources.map((l) => (
                <div key={l.label} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-neutral-800">
                    {l.label}
                    <span className="text-neutral-400"> · {l.kind === "ad" ? "paid ad" : l.kind === "social" ? "social, not paid" : "not social"}</span>
                  </span>
                  <span className="tabular-nums text-neutral-600">{num(l.bookings)}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-neutral-500 max-w-3xl">
            Ad spend comes from the bank feed in the accounting ledger{report.ledgerThrough ? `, which has ad charges through ${report.ledgerThrough}` : ""}, so the current month fills in as charges post.
            Spend is studio-wide even when one studio is selected. Spend per booking uses whichever count is selected above;
            the two link counts are measured from the link saved with each booking and show -- for months before {linksSince}. Estimated value prices every guest at the average
            online prepayment, since most guests pay at the studio. * marks the month in progress.
          </p>
        </div>
      )}
    </ReportPage>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`${vulfMono.className} rounded-full border px-3 py-1.5 text-xs transition-colors ${
        active ? "border-black bg-black text-white" : "border-black/20 text-neutral-600 hover:border-black/40"
      }`}
    >
      {children}
    </button>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4">
      <p className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-400`}>{label}</p>
      <p className="text-2xl font-bold text-neutral-900 mt-1 tabular-nums">{value}</p>
      <p className="text-xs text-neutral-500 mt-1">{sub}</p>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4">
      <p className="font-semibold text-sm mb-2">{title}</p>
      {children}
    </div>
  );
}

// Where paid-ad visits arrive and whether they stay (Google Analytics).
function AdLanding({ pages }: { pages: NonNullable<MarketingReport["adLanding"]> }) {
  const visits = pages.reduce((s, p) => s + p.sessions, 0);
  const seconds = pages.reduce((s, p) => s + p.seconds, 0);
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4 mb-6 text-sm">
      <p className="font-semibold text-neutral-900">Ad visitors stay about {Math.round(seconds / Math.max(1, visits))} seconds on the page they land on</p>
      <p className="text-neutral-600 mt-1 max-w-3xl">
        The pages ad visits arrived on in the selected months, from Google Analytics, all studios. A visit counts as stayed when it lasted over 10 seconds, viewed a second page, or ended in a booking or signup.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-400 text-right`}>
              <th className="text-left font-normal py-2">Landing page</th>
              <th className="font-normal px-3 py-2">Ad visits</th>
              <th className="font-normal px-3 py-2">Stayed</th>
              <th className="font-normal px-3 py-2">Avg. seconds</th>
              <th className="font-normal py-2">Bookings or signups</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {pages.map((p) => (
              <tr key={p.page} className="border-t border-black/5 text-right">
                <td className="text-left py-2 text-neutral-800 break-all">{p.page}</td>
                <td className="px-3 py-2">{num(p.sessions)}</td>
                <td className="px-3 py-2">{p.sessions ? `${Math.round((p.engaged / p.sessions) * 100)}%` : "--"}</td>
                <td className="px-3 py-2">{p.sessions ? Math.round(p.seconds / p.sessions) : "--"}</td>
                <td className="py-2">{num(p.actions)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// What visitors from each channel do on the website (Google Analytics):
// visits, and bookings confirmed in the same visit.
function AdVisits({ web }: { web: NonNullable<MarketingReport["web"]> }) {
  // Bookings reached GA from late October 2026, so leave out months before the
  // first one it saw rather than show them as zero.
  const tracked = [...new Set(web.filter((r) => r.bookings > 0).map((r) => r.month))].sort();
  const from = tracked[0];
  if (!from) return null;
  const rows = ["Paid Social", "Organic Social", "Organic Search", "Direct", "Other"].map((channel) => {
    const list = web.filter((r) => r.channel === channel && r.month >= from);
    const sessions = list.reduce((s, r) => s + r.sessions, 0), bookings = list.reduce((s, r) => s + r.bookings, 0);
    return { channel, sessions, bookings, rate: sessions ? bookings / sessions : 0 };
  }).filter((r) => r.sessions > 0);
  const paid = rows.find((r) => r.channel === "Paid Social");
  const label: Record<string, string> = { "Paid Social": "Paid ads (Instagram, Facebook, TikTok)", "Organic Social": "Social posts and bio links", "Organic Search": "Google and other search", Direct: "Typed in or untagged links", Other: "Everything else" };
  return (
    <div className="rounded-xl border border-black/10 bg-white p-4 mb-6 text-sm">
      <p className="font-semibold text-neutral-900">
        {paid ? `Ads brought ${num(paid.sessions)} website visits and ${num(paid.bookings)} booking${paid.bookings === 1 ? "" : "s"} in those visits` : "What visitors from each channel do on the website"}
      </p>
      <p className="text-neutral-600 mt-1 max-w-3xl">
        From Google Analytics, {monthLabel(from, true)} on, all studios. A booking counts when it is confirmed in the same visit, so someone who taps an ad and books later in another browser shows up under that later visit instead.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-400 text-right`}>
              <th className="text-left font-normal py-2">Where the visit came from</th>
              <th className="font-normal px-3 py-2">Visits</th>
              <th className="font-normal px-3 py-2">Bookings</th>
              <th className="font-normal py-2">Booked per 100 visits</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.channel} className="border-t border-black/5 text-right">
                <td className={`text-left py-2 ${r.channel === "Paid Social" ? "font-semibold text-neutral-900" : "text-neutral-800"}`}>{label[r.channel]}</td>
                <td className="px-3 py-2">{num(r.sessions)}</td>
                <td className="px-3 py-2">{num(r.bookings)}</td>
                <td className="py-2">{(r.rate * 100).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
