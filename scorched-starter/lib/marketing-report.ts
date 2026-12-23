// lib/marketing-report.ts (server-only)
//
// The marketing report at /admin/reporting/marketing, built for the social
// media manager's login as well as the full admin. It returns aggregates
// only: Meta and TikTok spend by month from the ledger (never the rest of
// account 6200, which also carries vendor fees), and confirmed bookings by
// month and by how the customer found us. No customer names, no P&L.
import { getSupabase } from "@/lib/supabase";
import { denverDateKey, todayInDenverYmd } from "@/lib/timezone";
import { ATTRIBUTION_LIVE_FROM, isLinkInBio, isPaidAttribution, isSocialLink } from "@/lib/attribution";
import { webReport } from "@/lib/ga-report";

const MARKETING_ACCOUNT = "6200";

// Ad platforms by ledger memo. Meta bills as "FACEBK *..."; TikTok as "TIKTOK ...".
type Platform = "meta" | "tiktok";
function adPlatformOf(memo: string | null): Platform | null {
  if (/FACEBK|FACEBOOK|META PLATFORMS/i.test(memo ?? "")) return "meta";
  if (/TIKTOK/i.test(memo ?? "")) return "tiktok";
  return null;
}

// Self-reported sources where the ads run. Counts organic followers too, so
// cost per booking against these is a floor, not the true paid figure.
const SOCIAL_SOURCES = new Set(["Instagram", "Facebook", "TikTok"]);

export type MarketingMonth = {
  month: string; // YYYY-MM, Denver
  partial: boolean;
  spend: { meta: number; tiktok: number; total: number }; // dollars
  bookings: number;
  guests: number;
  social: { bookings: number; guests: number; instagram: number; facebook: number; tiktok: number };
  paidClicks: number; // bookings that arrived through a tagged ad link
  paidGuests: number;
  linkInBio: number; // bookings that arrived through the Instagram bio link
  // Bookings that arrived through any Instagram, Facebook or TikTok link (ads
  // and the bio link included), measured from the link saved with the
  // booking. Null for months before links were saved.
  links: null | { bookings: number; guests: number };
  onlineRevenue: number; // dollars actually prepaid online, all bookings
};

export type MarketingReport = {
  asOf: string;
  months: MarketingMonth[];
  // Average online price per guest across the window, used to estimate the
  // value of bookings that pay in the studio. Null if nothing was prepaid.
  pricePerGuest: number | null;
  sources: { source: string; bookings: number; guests: number }[];
  ledgerThrough: string | null; // latest ledger date carrying an ad charge
  linksFrom: string; // YYYY-MM-DD bookings started saving their link
  // Every link bookings in the window arrived through, most bookings first.
  linkSources: { label: string; kind: "ad" | "social" | "other"; bookings: number }[];
  // Website visits by channel from Google Analytics, studio-wide, per month in
  // the window. Null when GA is not connected. Bookings are booking_confirmed
  // events in the same visit, so a click that books later on another browser
  // counts under that later visit's channel instead.
  web: null | { month: string; channel: string; sessions: number; bookings: number }[];
  // The pages paid-ad visits arrive on across the window, from Google
  // Analytics, most visits first. Null when GA is not connected.
  adLanding: null | { page: string; sessions: number; engaged: number; actions: number; seconds: number }[];
};

// GA's channels the report compares; everything else folds into "Other".
const WEB_CHANNELS = ["Paid Social", "Organic Social", "Organic Search", "Direct"];

async function webByChannel(keys: string[]): Promise<MarketingReport["web"]> {
  try {
    const [channels, bookings] = await Promise.all([webReport("channels"), webReport("channelBookings")]);
    const out = new Map<string, { month: string; channel: string; sessions: number; bookings: number }>();
    const row = (month: string, ch: string) => {
      const channel = WEB_CHANNELS.includes(ch) ? ch : "Other";
      const k = `${month}|${channel}`;
      if (!out.has(k)) out.set(k, { month, channel, sessions: 0, bookings: 0 });
      return out.get(k)!;
    };
    for (const r of channels.rows) {
      const month = String(r[0]).slice(0, 7);
      if (keys.includes(month)) row(month, String(r[1])).sessions += Number(r[2]);
    }
    for (const r of bookings.rows) {
      const month = String(r[0]).slice(0, 7);
      if (keys.includes(month)) row(month, String(r[1])).bookings += Number(r[3]);
    }
    return [...out.values()];
  } catch {
    return null;
  }
}

async function adLandingPages(keys: string[]): Promise<MarketingReport["adLanding"]> {
  try {
    const { rows } = await webReport("paidLanding");
    const pages = new Map<string, { page: string; sessions: number; engaged: number; actions: number; seconds: number }>();
    for (const r of rows) {
      const page = String(r[1]);
      // Staff previewing an ad land in the admin; "(not set)" has no page.
      if (!keys.includes(String(r[0])) || page.startsWith("/admin") || !page.startsWith("/")) continue;
      const p = pages.get(page) ?? { page, sessions: 0, engaged: 0, actions: 0, seconds: 0 };
      p.sessions += Number(r[2]); p.engaged += Number(r[3]); p.actions += Number(r[4]); p.seconds += Number(r[5]);
      pages.set(page, p);
    }
    return [...pages.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 6);
  } catch {
    return null;
  }
}

function monthKeys(count: number, today: string): string[] {
  const [y, m] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export async function buildMarketingReport(monthCount: number, location: "orem" | "slc" | null): Promise<MarketingReport> {
  const sb = getSupabase();
  const today = todayInDenverYmd();
  const keys = monthKeys(monthCount, today);
  const from = `${keys[0]}-01`;
  // A few hours early so Denver-evening bookings on the 1st are not missed;
  // each row is bucketed by its Denver date below.
  const fromUtc = new Date(Date.parse(`${from}T00:00:00Z`) - 12 * 3600_000).toISOString();

  const months = new Map<string, MarketingMonth>(keys.map((k) => [k, {
    month: k,
    partial: k === today.slice(0, 7),
    spend: { meta: 0, tiktok: 0, total: 0 },
    bookings: 0,
    guests: 0,
    social: { bookings: 0, guests: 0, instagram: 0, facebook: 0, tiktok: 0 },
    paidClicks: 0,
    paidGuests: 0,
    linkInBio: 0,
    links: k >= ATTRIBUTION_LIVE_FROM.slice(0, 7) ? { bookings: 0, guests: 0 } : null,
    onlineRevenue: 0,
  }]));

  // ── Ad spend ──
  const { data: lines, error: lineErr } = await sb
    .from("journal_lines")
    .select("amount, accounts!inner(code), journal_entries!inner(entry_date, memo)")
    .eq("accounts.code", MARKETING_ACCOUNT)
    .gte("journal_entries.entry_date", from);
  if (lineErr) throw lineErr;
  let ledgerThrough: string | null = null;
  type Line = { amount: number | string; journal_entries: { entry_date: string; memo: string | null } };
  for (const l of (lines ?? []) as unknown as Line[]) {
    const platform = adPlatformOf(l.journal_entries.memo);
    if (!platform) continue;
    const row = months.get(l.journal_entries.entry_date.slice(0, 7));
    if (!row) continue;
    row.spend[platform] += Number(l.amount);
    if (!ledgerThrough || l.journal_entries.entry_date > ledgerThrough) ledgerThrough = l.journal_entries.entry_date;
  }

  // ── Bookings ── (paged: PostgREST caps a response at 1000 rows)
  type B = {
    created_at: string; party_size: number; amount_paid: number; referral_source: string | null;
    utm_source: string | null; utm_medium: string | null; utm_content: string | null; click_id_kind: string | null;
  };
  const bookings: B[] = [];
  for (let page = 0; ; page++) {
    let q = sb
      .from("bookings")
      .select("created_at, party_size, amount_paid, referral_source, utm_source, utm_medium, utm_content, click_id_kind")
      .eq("status", "confirmed")
      .gte("created_at", fromUtc)
      .order("created_at", { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (location) q = q.eq("location", location);
    const { data, error } = await q;
    if (error) throw error;
    bookings.push(...((data ?? []) as B[]));
    if (!data || data.length < 1000) break;
  }

  const sources = new Map<string, { bookings: number; guests: number }>();
  const linkSources = new Map<string, MarketingReport["linkSources"][number]>();
  let prepaidCents = 0;
  let prepaidGuests = 0;
  for (const b of bookings) {
    const row = months.get(denverDateKey(b.created_at).slice(0, 7));
    if (!row) continue;
    const guests = b.party_size ?? 1;
    row.bookings += 1;
    row.guests += guests;
    row.onlineRevenue += (b.amount_paid ?? 0) / 100;
    if (b.amount_paid > 0) { prepaidCents += b.amount_paid; prepaidGuests += guests; }
    const src = b.referral_source || "Not given";
    if (SOCIAL_SOURCES.has(src)) {
      row.social.bookings += 1;
      row.social.guests += guests;
      if (src === "Instagram") row.social.instagram += 1;
      else if (src === "Facebook") row.social.facebook += 1;
      else row.social.tiktok += 1;
    }
    if (isPaidAttribution(b)) { row.paidClicks += 1; row.paidGuests += guests; }
    if (isLinkInBio(b)) row.linkInBio += 1;
    if (row.links && isSocialLink(b)) { row.links.bookings += 1; row.links.guests += guests; }
    if (b.utm_source || b.click_id_kind) {
      const paid = isPaidAttribution(b);
      const label = paid ? `Ad link (${b.utm_source ?? b.click_id_kind})` : isLinkInBio(b) ? "Instagram bio link" : b.utm_source ?? `${b.click_id_kind} link`;
      const entry = linkSources.get(label) ?? { label, kind: paid ? "ad" : isSocialLink(b) ? "social" : "other", bookings: 0 };
      entry.bookings += 1;
      linkSources.set(label, entry);
    }
    const s = sources.get(src) ?? { bookings: 0, guests: 0 };
    s.bookings += 1;
    s.guests += guests;
    sources.set(src, s);
  }

  for (const row of months.values()) {
    row.spend.meta = round2(row.spend.meta);
    row.spend.tiktok = round2(row.spend.tiktok);
    row.spend.total = round2(row.spend.meta + row.spend.tiktok);
    row.onlineRevenue = round2(row.onlineRevenue);
  }

  const [web, adLanding] = await Promise.all([webByChannel(keys), adLandingPages(keys)]);

  return {
    asOf: new Date().toISOString(),
    web,
    adLanding,
    months: keys.map((k) => months.get(k)!),
    pricePerGuest: prepaidGuests > 0 ? round2(prepaidCents / 100 / prepaidGuests) : null,
    sources: [...sources.entries()]
      .map(([source, v]) => ({ source, ...v }))
      .sort((a, b) => b.bookings - a.bookings),
    ledgerThrough,
    linksFrom: ATTRIBUTION_LIVE_FROM,
    linkSources: [...linkSources.values()].sort((a, b) => b.bookings - a.bookings),
  };
}
