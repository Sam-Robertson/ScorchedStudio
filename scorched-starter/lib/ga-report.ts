// lib/ga-report.ts (server-only)
//
// Google Analytics traffic for the reports (Website page, Marketing ad visits,
// the daily insights' facts) and /api/admin/web/[name]. Rows keep the shapes
// of the retired dashboard snapshot, fetched with the GA Data API.
//
// Needs GA_PROPERTY_ID and GA_SERVICE_ACCOUNT_JSON (a service account with
// Viewer on the GA4 property; raw JSON or base64). Results are cached per
// server instance for an hour: GA itself updates a few times a day.
import { createSign } from "crypto";
import { todayInDenverYmd } from "@/lib/timezone";

const GA_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
// Must match lib/analytics.ts GA_KEY_EVENTS plus GA's own ecommerce events.
export const GA_EVENTS = ["booking_confirmed", "course_enrolled", "membership_started", "contact_submitted", "job_application", "newsletter_signup", "purchase", "begin_checkout"];
const DATA_STARTS_AT = "2025-06-06";
const CACHE_MS = 60 * 60 * 1000;

type Row = (string | number)[];
type Creds = { sa: { client_email: string; private_key: string }; propertyId: string };

function gaCredentials(): Creds | null {
  const raw = process.env.GA_SERVICE_ACCOUNT_JSON;
  const propertyId = (process.env.GA_PROPERTY_ID || "").replace(/^properties\//, "").trim();
  if (!raw || !propertyId) return null;
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const sa = JSON.parse(text);
  if (!sa.client_email || !sa.private_key) throw new Error("GA_SERVICE_ACCOUNT_JSON has no client_email/private_key");
  return { sa, propertyId };
}

async function googleJson(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Google error bodies carry a message; surface that, never the request.
    const err = json as { error?: { message?: string } | string; error_description?: string };
    const msg = (typeof err.error === "object" ? err.error?.message : err.error_description) || res.statusText;
    throw new Error(`${new URL(url).host}: ${msg}`);
  }
  return json;
}

let tokenCache: { token: string; exp: number } | null = null;
async function accessToken(sa: Creds["sa"]): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: sa.client_email, scope: GA_SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  const res = await googleJson("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${unsigned}.${signature}`,
  });
  if (typeof res.access_token !== "string") throw new Error("Google token endpoint returned no access_token");
  tokenCache = { token: res.access_token, exp: Date.now() + 3500_000 };
  return res.access_token;
}

type ReportOpts = { dimensions: string[]; metrics: string[]; orderBy?: string; limit?: number; filter?: { field: string; values: string[] } };

async function runReport(creds: Creds, from: string, to: string, { dimensions, metrics, orderBy, limit = 10000, filter }: ReportOpts): Promise<Row[]> {
  const body: Record<string, unknown> = {
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: dimensions.map((name) => ({ name })),
    metrics: metrics.map((name) => ({ name })),
    limit,
    keepEmptyRows: false,
  };
  if (orderBy) body.orderBys = [{ metric: { metricName: orderBy }, desc: true }];
  if (filter) body.dimensionFilter = { filter: { fieldName: filter.field, inListFilter: { values: filter.values } } };
  const res = await googleJson(`https://analyticsdata.googleapis.com/v1beta/properties/${creds.propertyId}:runReport`, {
    method: "POST",
    headers: { authorization: "Bearer " + (await accessToken(creds.sa)), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  // GA dates come back as YYYYMMDD; yearMonth as YYYYMM.
  const fixDate = (name: string, v: string) => (name === "date" ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : name === "yearMonth" ? `${v.slice(0, 4)}-${v.slice(4, 6)}` : v);
  type GaRow = { dimensionValues: { value: string }[]; metricValues: { value: string }[] };
  return ((res.rows as GaRow[] | undefined) ?? []).map((r) => [
    ...r.dimensionValues.map((d, i) => fixDate(dimensions[i], d.value)),
    ...r.metricValues.map((m) => Number(m.value)),
  ]);
}

// Keeps the top N rows per month (rows are [month, key, sessions-ish, ...]).
function topPerMonth(rows: Row[], n: number): Row[] {
  const seen = new Map<string | number, number>();
  return rows.filter((r) => { const c = seen.get(r[0]) || 0; seen.set(r[0], c + 1); return c < n; });
}

const REPORTS: Record<string, (run: (o: ReportOpts) => Promise<Row[]>) => Promise<Row[]>> = {
  daily: (run) => run({ dimensions: ["date"], metrics: ["sessions", "activeUsers", "newUsers", "screenPageViews", "engagedSessions", "keyEvents", "eventCount", "userEngagementDuration"] }),
  channels: (run) => run({ dimensions: ["date", "sessionDefaultChannelGroup"], metrics: ["sessions", "activeUsers", "keyEvents"] }),
  sources: async (run) => topPerMonth(await run({ dimensions: ["yearMonth", "sessionSourceMedium"], metrics: ["sessions", "activeUsers", "keyEvents"], orderBy: "sessions", limit: 5000 }), 40),
  pages: async (run) => topPerMonth(await run({ dimensions: ["yearMonth", "pagePath"], metrics: ["screenPageViews", "activeUsers", "bounceRate", "userEngagementDuration"], orderBy: "screenPageViews", limit: 5000 }), 40),
  events: (run) => run({ dimensions: ["date", "eventName"], metrics: ["eventCount", "eventValue"], filter: { field: "eventName", values: GA_EVENTS } }),
  cities: async (run) => topPerMonth(await run({ dimensions: ["yearMonth", "city", "region"], metrics: ["sessions", "activeUsers", "keyEvents"], orderBy: "sessions", limit: 5000 }), 25),
  devices: (run) => run({ dimensions: ["yearMonth", "deviceCategory"], metrics: ["sessions", "activeUsers", "keyEvents"] }),
  // Bookings by the channel of the visit they happened in: [month, channel, event, count].
  channelBookings: (run) => run({ dimensions: ["yearMonth", "sessionDefaultChannelGroup", "eventName"], metrics: ["eventCount"], filter: { field: "eventName", values: ["booking_confirmed"] } }),
  // Where visits from paid ads land and what they do there: [month, landing page, sessions, engaged sessions, key events, engagement seconds].
  paidLanding: async (run) => topPerMonth(await run({ dimensions: ["yearMonth", "landingPage"], metrics: ["sessions", "engagedSessions", "keyEvents", "userEngagementDuration"], orderBy: "sessions", limit: 2000, filter: { field: "sessionDefaultChannelGroup", values: ["Paid Social"] } }), 15),
};
export const WEB_REPORT_NAMES = Object.keys(REPORTS);

function window13Months(): { from: string; to: string } {
  const to = todayInDenverYmd();
  const [y, m] = to.split("-").map(Number);
  const back = new Date(Date.UTC(y, m - 1 - 12, 1)).toISOString().slice(0, 10);
  // 13 months back, so a month can be compared with the same month last year.
  return { from: back > DATA_STARTS_AT ? back : DATA_STARTS_AT, to };
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as Promise<T>;
  const value = make();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}

/** One web document, {id, from, to, rows}, as the Website tab reads it. */
export async function webReport(name: string): Promise<{ id: string; from: string; to: string; rows: Row[] }> {
  const creds = gaCredentials();
  if (!creds) throw new Error("GA_PROPERTY_ID and GA_SERVICE_ACCOUNT_JSON are not set");
  const make = REPORTS[name];
  if (!make) throw new Error("Unknown web report");
  const { from, to } = window13Months();
  return cached(`${name}:${from}:${to}`, async () => ({ id: name, from, to, rows: await make((o) => runReport(creds, from, to, o)) }));
}

/** Whether GA is connected, in the shape of the snapshot's web-meta document. */
export async function webMeta(): Promise<Record<string, unknown>> {
  let creds: Creds | null;
  try { creds = gaCredentials(); } catch (e) { return { connected: false, error: (e as Error).message }; }
  if (!creds) return { connected: false, reason: "GA_PROPERTY_ID and GA_SERVICE_ACCOUNT_JSON are not set on the site" };
  try {
    const daily = await webReport("daily");
    return { connected: true, propertyId: creds.propertyId, from: daily.from, to: daily.to, fetchedAt: new Date().toISOString(), events: GA_EVENTS, days: daily.rows.length };
  } catch (e) {
    return { connected: false, propertyId: creds.propertyId, error: (e as Error).message };
  }
}
