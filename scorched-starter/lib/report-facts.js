// lib/report-facts.js (server-only)
//
// The Home tab's facts: week and month comparisons, targets, capacity, trend
// and cash, computed from the same report data the dashboard charts use.
// Copied verbatim from factsDoc in scripts/dashboard-snapshot.mjs so the
// on-site Home tab (/api/admin/facts) matches what the Claude artifact showed.
// The script keeps its own copy because the daily routine downloads it alone
// and checks its hash; once the artifact is retired, delete the script's copy.
// Plain JS on purpose: a verbatim port, not retyped.

const ONLINE_BOOKING_LAUNCH_NOTE = "2026-03-24";

// ── date helpers (mirror shared.js so preset keys line up) ───────────────────
const pad = (n) => String(n).padStart(2, "0");
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function denverDateKey(iso) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(iso));
  const g = (t) => parts.find((p) => p.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

// Customer identity, same rule as the old Capacity tab: bookings share a
// customer when their emails match OR their normalized phones match
// (union-find, transitive). Only the resulting group id is exported.
function customerGroups(bookings) {
  const parent = bookings.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const byEmail = new Map(), byPhone = new Map();
  const normPhone = (p) => { if (!p) return null; let d = p.replace(/\D/g, ""); if (d.length === 11 && d.startsWith("1")) d = d.slice(1); return d.length >= 7 ? d : null; };
  bookings.forEach((b, i) => {
    const email = (b.email || "").toLowerCase().trim();
    if (email) { const prev = byEmail.get(email); if (prev == null) byEmail.set(email, i); else union(prev, i); }
    const phone = normPhone(b.phone);
    if (phone) { const prev = byPhone.get(phone); if (prev == null) byPhone.set(phone, i); else union(prev, i); }
  });
  const ids = new Map(), out = new Map();
  bookings.forEach((b, i) => { const r = find(i); if (!ids.has(r)) ids.set(r, ids.size + 1); out.set(b.id, ids.get(r)); });
  return out;
}

// ── Website traffic (Google Analytics Data API) ─────────────────────────────
// Auth is a service account: a short-lived JWT signed with its private key is
// swapped for an access token, no library needed. GA_SERVICE_ACCOUNT_JSON is
// the key file's contents (raw JSON or base64); GA_PROPERTY_ID the numeric

export function factsDoc({ pl, bookings, salesAll, webDocs, today, balance, cashflow, projections, seasonality }) {
  const shift = (ymd, n) => { const d = new Date(ymd + "T12:00:00"); d.setDate(d.getDate() + n); return toDateStr(d); };
  const between = (d, w) => d >= w.start && d <= w.end;
  const win = (n, endOffset = 0) => { const end = shift(today, endOffset); return { start: shift(end, -(n - 1)), end }; };
  const w7 = { now: win(7), prev: win(7, -7) }, w28 = { now: win(28), prev: win(28, -28) };
  const round2 = (x) => Math.round(x * 100) / 100;
  const pct1 = (x) => Math.round(x * 1000) / 10;
  const cmp = (now, prev) => ({ now, prev, changePct: prev > 0 ? pct1((now - prev) / prev) : null });

  // Square net sales per day is the only daily revenue series.
  const daily = (salesAll.daily || []).map((d) => [d.date, d.netSales]);
  const sumDays = (w) => round2(daily.filter(([d]) => between(d, w)).reduce((s, [, v]) => s + v, 0));
  const month = today.slice(0, 7), dom = Number(today.slice(8, 10));
  const pm = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1);
  const prevMonth = `${pm.getFullYear()}-${pad(pm.getMonth() + 1)}`;
  const prevMonthDays = new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate();
  const mtd = { start: month + "-01", end: today };
  const prevMtd = { start: prevMonth + "-01", end: `${prevMonth}-${pad(Math.min(dom, prevMonthDays))}` };

  // Ledger: last full month vs the one before (the in-progress month is excluded).
  const months = [...pl.months].sort((a, b) => a.period_month.localeCompare(b.period_month)).filter((m) => m.period_month.slice(0, 7) < month);
  const lineSum = (code, ym) => round2(pl.lines.filter((l) => l.code === code && l.period_month.slice(0, 7) === ym).reduce((s, l) => s + Number(l.amount), 0));
  const ledgerMonth = (m) => (m ? { month: m.period_month.slice(0, 7), revenue: round2(m.revenue), grossProfit: round2(m.gross_profit), operatingExpenses: round2(m.operating_expenses), ebitda: round2(m.ebitda), netIncome: round2(m.net_income), marketing: lineSum("6200", m.period_month.slice(0, 7)), labor: round2(lineSum("6000", m.period_month.slice(0, 7)) + lineSum("6010", m.period_month.slice(0, 7))) } : null);

  // Bookings by the Denver day they were made; seats by session date.
  const created = (b) => denverDateKey(b.created_at);
  const madeIn = (w) => bookings.filter((b) => between(created(b), w));
  const confirmedIn = (w) => madeIn(w).filter((b) => b.status === "confirmed");
  const seatsFor = (w) => bookings.filter((b) => b.status === "confirmed" && between(b.date, w)).reduce((s, b) => s + b.party_size, 0);
  const sourceShares = (w) => {
    const list = confirmedIn(w), m = new Map();
    for (const b of list) { const k = b.referral_source || "(not recorded)"; m.set(k, (m.get(k) || 0) + 1); }
    return [...m].map(([source, count]) => ({ source, count, sharePct: list.length ? pct1(count / list.length) : 0 })).sort((a, b) => b.count - a.count).slice(0, 6);
  };
  const cancelRate = (w) => { const l = madeIn(w); return l.length ? pct1(l.filter((b) => b.status === "cancelled").length / l.length) : null; };
  const avgParty = (w) => { const l = confirmedIn(w); return l.length ? Math.round((l.reduce((s, b) => s + b.party_size, 0) / l.length) * 10) / 10 : null; };
  const confirmedAll = bookings.filter((b) => b.status === "confirmed").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const groups = customerGroups(confirmedAll);
  const firstSeen = new Map();
  for (const b of confirmedAll) { const g = groups.get(b.id); if (!firstSeen.has(g)) firstSeen.set(g, created(b)); }
  const returningIn = (w) => confirmedIn(w).filter((b) => firstSeen.get(groups.get(b.id)) < created(b)).length;
  const byLocation = (w) => { const m = {}; for (const b of confirmedIn(w)) { const k = b.location || "orem"; m[k] = (m[k] || 0) + 1; } return m; };

  const facts = {
    asOf: today,
    windows: { last7: w7.now, prev7: w7.prev, last28: w28.now, prev28: w28.prev, monthToDate: mtd, prevMonthToSamePoint: prevMtd },
    squareSales: {
      note: "Square net sales per day (in-studio). Online bookings, courses and memberships go through Stripe and are not in these figures; the ledger below has everything.",
      last7: cmp(sumDays(w7.now), sumDays(w7.prev)), last28: cmp(sumDays(w28.now), sumDays(w28.prev)), monthToDate: cmp(sumDays(mtd), sumDays(prevMtd)),
    },
    ledger: { note: "Cash-basis ledger, whole months only.", lastFullMonth: ledgerMonth(months[months.length - 1]), monthBefore: ledgerMonth(months[months.length - 2]) },
    bookings: {
      note: "Online bookings only (launched " + ONLINE_BOOKING_LAUNCH_NOTE + "). 'madeConfirmed' counts by the day the booking was created; 'seats' by session date. seats.next7.now is what is booked so far for the coming 7 days (more will be added, bookings are usually made close to the date) against the past 7 days' seats.",
      madeConfirmed: { last7: cmp(confirmedIn(w7.now).length, confirmedIn(w7.prev).length), last28: cmp(confirmedIn(w28.now).length, confirmedIn(w28.prev).length) },
      seats: { last7: cmp(seatsFor(w7.now), seatsFor(w7.prev)), next7: cmp(seatsFor({ start: shift(today, 1), end: shift(today, 7) }), seatsFor({ start: shift(today, -6), end: today })) },
      cancellationRatePct: { last28: cancelRate(w28.now), prev28: cancelRate(w28.prev) },
      avgPartySize: { last28: avgParty(w28.now), prev28: avgParty(w28.prev) },
      sources: { last28: sourceShares(w28.now), prev28: sourceShares(w28.prev) },
      returning: { last28: { returning: returningIn(w28.now), confirmed: confirmedIn(w28.now).length }, prev28: { returning: returningIn(w28.prev), confirmed: confirmedIn(w28.prev).length } },
      byLocation: { last28: byLocation(w28.now) },
    },
    web: null,
  };

  // Targets (Plan tab): the month in progress against its target, and the last full month.
  const tRows = (projections && projections.projectionVsActual) || [];
  const dim = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  if (tRows.length) {
    const tFor = (ym) => tRows.find((r) => String(r.period_month).slice(0, 7) === ym);
    const cur = pl.months.find((m) => m.period_month.slice(0, 7) === month);
    const n = (v) => (v == null ? null : round2(Number(v)));
    const t = tFor(month);
    const lastFull = months[months.length - 1], lt = lastFull ? tFor(lastFull.period_month.slice(0, 7)) : null;
    let thisMonth = null;
    if (t) {
      const soFar = round2(cur ? Number(cur.revenue) : 0), tr = n(t.proj_revenue), left = Math.max(1, dim - dom);
      thisMonth = { month, revenueTarget: tr, revenueSoFar: soFar, revenuePctOfTarget: tr ? pct1(soFar / tr) : null, elapsedPct: pct1(dom / dim), onPaceFor: round2(soFar / (dom / dim)), neededPerDay: tr ? round2(Math.max(0, tr - soFar) / left) : null, daysLeft: dim - dom, ebitdaTarget: n(t.proj_ebitda), ebitdaSoFar: round2(cur ? Number(cur.ebitda) : 0) };
    }
    facts.targets = {
      note: "Monthly revenue and EBITDA targets Sam entered (Plan tab). thisMonth compares the ledger month to date with its target: revenuePctOfTarget above elapsedPct means ahead of pace. onPaceFor scales month-to-date revenue to a full month. neededPerDay is what the remaining days must average to land on target.",
      monthsWithTargets: tRows.length,
      thisMonth,
      lastFullMonth: lt && lastFull ? { month: lastFull.period_month.slice(0, 7), revenueTarget: n(lt.proj_revenue), revenueActual: round2(lastFull.revenue), ebitdaTarget: n(lt.proj_ebitda), ebitdaActual: round2(lastFull.ebitda) } : null,
    };
  } else {
    facts.targets = null;
  }

  // Capacity: which session days and times fill, so a recommendation can point at the quiet ones.
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const emptyWeek = () => ({ Mon: 0, Tue: 0, Wed: 0, Thu: 0, Fri: 0, Sat: 0, Sun: 0 });
  const dowOf = (ymd) => DOW[new Date(ymd + "T12:00:00").getDay()];
  const seatsByDow = (w) => { const m = emptyWeek(); for (const b of bookings) if (b.status === "confirmed" && between(b.date, w)) m[dowOf(b.date)] += b.party_size; return m; };
  const topSlots = (w) => { const m = new Map(); for (const b of bookings) if (b.status === "confirmed" && between(b.date, w) && b.time_slot) m.set(b.time_slot, (m.get(b.time_slot) || 0) + 1); return [...m].map(([slot, count]) => ({ slot, bookings: count })).sort((a, b) => b.bookings - a.bookings).slice(0, 5); };
  const leadDays = (w) => { const xs = bookings.filter((b) => b.status === "confirmed" && between(created(b), w)).map((b) => Math.round((new Date(b.date + "T12:00:00") - new Date(created(b) + "T12:00:00")) / 86400000)).sort((a, b) => a - b); return xs.length ? xs[Math.floor(xs.length / 2)] : null; };
  facts.capacity = {
    note: "Confirmed seats by session weekday (last 28 days vs the 28 before), the busiest time slots, and the median days between booking and visit. Low weekdays are where a promotion has room.",
    seatsByWeekday: { last28: seatsByDow(w28.now), prev28: seatsByDow(w28.prev) },
    topSlots: { last28: topSlots(w28.now) },
    medianLeadTimeDays: { last28: leadDays(w28.now), prev28: leadDays(w28.prev) },
  };
  const salesByDow = (w) => { const m = emptyWeek(); for (const [d, v] of daily) if (between(d, w)) m[dowOf(d)] = round2(m[dowOf(d)] + v); return m; };
  facts.squareSales.byWeekday = { last28: salesByDow(w28.now), prev28: salesByDow(w28.prev) };

  // Trend: six full months plus the month in progress, for direction and seasonality.
  const bookingsMadeIn = (ym) => bookings.filter((b) => b.status === "confirmed" && created(b).slice(0, 7) === ym).length;
  const seatsIn = (ym) => bookings.filter((b) => b.status === "confirmed" && b.date.slice(0, 7) === ym).reduce((s, b) => s + b.party_size, 0);
  const trendMonths = [...months.slice(-6), ...pl.months.filter((m) => m.period_month.slice(0, 7) === month)];
  const lastYear = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;
  const lyRow = ((seasonality && seasonality.rows) || []).find((x) => String(x.period_month).slice(0, 7) === lastYear);
  facts.trend = {
    note: "Oldest first; the last row is the month in progress (partial). bookingsMade counts confirmed online bookings by the day they were made (none before " + ONLINE_BOOKING_LAUNCH_NOTE + "); seats by session date; marketing is ledger account 6200.",
    months: trendMonths.map((m) => { const ym = m.period_month.slice(0, 7); return { month: ym, partial: ym === month, revenue: round2(m.revenue), ebitda: round2(m.ebitda), netIncome: round2(m.net_income), marketing: lineSum("6200", ym), bookingsMade: bookingsMadeIn(ym), seats: seatsIn(ym) }; }),
    sameMonthLastYear: lyRow ? { month: lastYear, revenue: round2(Number(lyRow.revenue)) } : null,
  };

  // Cash: what is in the bank and whether running the studio adds to it.
  const cashRows = ((balance && balance.rows) || []).filter((r) => r.type === "asset" && ["1000", "1100", "1110"].includes(String(r.code)));
  const opCash = new Map();
  for (const r of (cashflow && cashflow.rows) || []) if (r.activity === "operating") { const ym = String(r.period_month).slice(0, 7); opCash.set(ym, round2((opCash.get(ym) || 0) + Number(r.net_change))); }
  const opKeys = [...opCash.keys()].filter((k) => k < month).sort();
  const opAt = (i) => (opKeys[i] ? { month: opKeys[i], amount: opCash.get(opKeys[i]) } : null);
  facts.cash = {
    note: "Balance sheet as of today: checking plus the Square and Stripe clearing accounts. operatingCashFlow is cash from running the studio by month, before loan payments and purchases.",
    onHand: round2(cashRows.reduce((s, r) => s + Number(r.balance), 0)),
    byAccount: cashRows.map((r) => ({ name: r.name, balance: round2(Number(r.balance)) })),
    operatingCashFlow: { lastFullMonth: opAt(opKeys.length - 1), monthBefore: opAt(opKeys.length - 2) },
  };

  const webDoc = (id) => (webDocs.find((d) => d.collection === "web" && d.doc_id === id) || {}).data;
  const wd = webDoc("daily");
  if (wd) {
    const rowsIn = (rows, w) => rows.filter((r) => between(r[0], w));
    const sum = (rows, i) => rows.reduce((s, r) => s + r[i], 0);
    const sessions = (w) => sum(rowsIn(wd.rows, w), 1), users = (w) => sum(rowsIn(wd.rows, w), 2), newUsers = (w) => sum(rowsIn(wd.rows, w), 3), engaged = (w) => sum(rowsIn(wd.rows, w), 5);
    const channelShares = (w) => {
      const list = rowsIn(webDoc("channels").rows, w), total = sum(list, 2), m = new Map();
      for (const r of list) m.set(r[1], (m.get(r[1]) || 0) + r[2]);
      return [...m].map(([channel, s]) => ({ channel, sessions: s, sharePct: total ? pct1(s / total) : 0 })).sort((a, b) => b.sessions - a.sessions).slice(0, 6);
    };
    const eventCounts = (w) => { const m = {}; for (const r of rowsIn(webDoc("events").rows, w)) m[r[1]] = (m[r[1]] || 0) + r[2]; return m; };
    const topPages = (ym) => { const m = new Map(); for (const r of webDoc("pages").rows.filter((r) => r[0] === ym && !String(r[1]).startsWith("/admin"))) m.set(r[1], (m.get(r[1]) || 0) + r[2]); return [...m].map(([path, views]) => ({ path, views })).sort((a, b) => b.views - a.views).slice(0, 8); };
    facts.web = {
      note: "Google Analytics. Yesterday fills in during the morning, so the last day is usually light.",
      sessions: { last7: cmp(sessions(w7.now), sessions(w7.prev)), last28: cmp(sessions(w28.now), sessions(w28.prev)) },
      visitors: { last28: cmp(users(w28.now), users(w28.prev)), newSharePct: { last28: users(w28.now) ? pct1(newUsers(w28.now) / users(w28.now)) : null } },
      engagementRatePct: { last28: sessions(w28.now) ? pct1(engaged(w28.now) / sessions(w28.now)) : null, prev28: sessions(w28.prev) ? pct1(engaged(w28.prev) / sessions(w28.prev)) : null },
      channels: { last28: channelShares(w28.now), prev28: channelShares(w28.prev) },
      events: { last7: eventCounts(w7.now), last28: eventCounts(w28.now) },
      topPages: { thisMonth: topPages(month), lastMonth: topPages(prevMonth) },
    };
  }
  return facts;
}
