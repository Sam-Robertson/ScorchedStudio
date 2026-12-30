// lib/reporting/money.ts (server-only)
//
// The Money section of /admin/reporting, four pages that each answer one
// question:
//   profit   Is the studio making money, and is the month on track?
//   revenue  Where does the money come from, and what does a guest bring in?
//   costs    Where does it go, account by account, and what is growing?
//   cash     How much is in the bank, where did it go, what is owed?
//
// Totals, tiles and every "vs before" use whole ledger months only, so a
// half-finished month never drags a trend down. The month in progress comes
// back as `current` (same shape as a month row) for the charts and tables to
// show as a lighter "so far" bar; it is never added into a total. Every
// "vs before" compares against the same number of months immediately before the window, and is null when
// that earlier window reaches back before the ledger starts.
//
// Cost of goods is booked when supplies are bought, not when they are used,
// so a single month's gross margin swings on purchase timing. Margins that
// lean on COGS are also given as 3-month rolling figures, labelled as such.
import { NextRequest } from "next/server";
import { GET as plGET } from "@/app/api/admin/accounting/reports/pl/route";
import { GET as cashflowGET } from "@/app/api/admin/accounting/reports/cash-flow/route";
import { GET as balanceGET } from "@/app/api/admin/accounting/reports/balance-sheet/route";
import { GET as projectionsGET } from "@/app/api/admin/accounting/projections/route";
import { GET as salesGET } from "@/app/api/admin/accounting/reports/sales/route";
import { GET as seasonalityGET } from "@/app/api/admin/accounting/reports/seasonality/route";
import {
  addDays, callRoute, daysInMonth, loadBookings, monthsEnding, prevMonth, round2, todayInDenverYmd, type PlReport,
} from "@/lib/reporting/common";

// Ledger accounts the groups are built from (supabase-accounting-setup.sql).
const LABOR = new Set(["6000", "6010"]);
const RENT = "6100";
const MARKETING = "6200";
const PROCESSING = "6300";
const DEPRECIATION = "7000";
const INTEREST = "8000";
const CASH_CODES = ["1000", "1100", "1110"];
// The ledger's first month with sales (grand opening 2025-07-28).
const FIRST_MONTH = "2025-08";
// Online booking opened in March 2026; April is its first whole month. Before
// that, guest counts are not in the bookings table, so per-guest figures
// (revenue, labor, marketing per guest or booking) start here and are null
// for earlier months rather than dividing by zero guests.
export const BOOKINGS_FROM = "2026-04";

export type MoneyPart = "profit" | "revenue" | "costs" | "cash";

type Target = { revenue: number | null; ebitda: number | null } | null;
type Window = { months: string[]; prev: string[] | null };

export type ProfitMonth = {
  month: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number | null;
  grossMargin3: number | null; // rolling 3 months
  labor: number;
  rent: number;
  marketing: number;
  otherOpex: number;
  ebitda: number;
  ebitdaMargin: number | null;
  depreciation: number;
  interest: number;
  netIncome: number;
  revenueLastYear: number | null;
  target: Target;
};

type Totals = { revenue: number; cogs: number; grossProfit: number; labor: number; rent: number; marketing: number; otherOpex: number; ebitda: number; netIncome: number };

export type ProfitReport = {
  asOf: string;
  months: ProfitMonth[];
  current: ProfitMonth; // the month in progress, so far
  totals: Totals;
  prevTotals: Totals | null;
  breakEven: {
    fixedPerMonth: number; // operating costs a month, last 3 full months
    variableRate: number; // COGS + card fees as a share of revenue, last 3 full months
    revenue: number | null; // revenue a month that covers both
    avgRevenue: number; // what the last 3 full months averaged
  };
  soFar: {
    month: string;
    day: number;
    daysInMonth: number;
    revenue: number; // ledger, payouts post a few days late
    ebitda: number;
    square: number;
    squarePrevSamePoint: number;
    lastMonthRevenue: number;
    lastYearRevenue: number | null;
    target: Target;
  };
};

export type RevenueMonth = {
  month: string;
  revenue: number;
  byAccount: Record<string, number>;
  square: number; // Square in-studio net sales
  seats: number; // confirmed online-booked guests whose visit fell in the month
  bookings: number; // confirmed bookings made in the month
  perSeat: number | null; // ledger revenue / booked guests
  revenueLastYear: number | null;
};

export type RevenueReport = {
  asOf: string;
  months: RevenueMonth[];
  current: RevenueMonth; // the month in progress, so far
  accounts: { code: string; name: string; total: number; prevTotal: number | null }[];
  totals: { revenue: number; seats: number; bookings: number; square: number };
  prevTotals: { revenue: number; seats: number; bookings: number; square: number } | null;
  guestsFrom: string | null; // first month in the window with online booking counts
  prevGuestsCounted: boolean; // the earlier window is wholly after online booking opened
  square: {
    from: string;
    to: string;
    total: number;
    orders: number;
    items: number;
    avgOrder: number | null;
    itemsPerOrder: number | null;
    prev: { total: number; orders: number; avgOrder: number | null; itemsPerOrder: number | null } | null;
    topItems: { name: string; revenue: number; quantity: number }[];
    byWeekday: { day: string; avgPerDay: number; days: number; total: number }[];
    weekly: { week: string; netSales: number; orders: number; partial: boolean }[];
  };
};

export type CostsMonth = {
  month: string;
  revenue: number;
  cogs: number;
  labor: number;
  rent: number;
  marketing: number;
  processing: number;
  other: number;
  total: number;
  laborPct: number | null;
  cogsPct3: number | null;
  marketingPct: number | null;
  seats: number;
  laborPerSeat: number | null;
  bookings: number;
  marketingPerBooking: number | null;
};

export type CostsReport = {
  asOf: string;
  months: CostsMonth[];
  current: CostsMonth; // the month in progress, so far
  accounts: { code: string; name: string; group: string; total: number; avgPerMonth: number; pctOfRevenue: number | null; lastMonth: number; thisMonth: number; prevTotal: number | null }[];
  totals: { costs: number; revenue: number; labor: number; cogs: number; rent: number; marketing: number; seats: number; bookings: number };
  prevTotals: { costs: number; revenue: number; labor: number; cogs: number; rent: number; marketing: number; seats: number; bookings: number } | null;
  guestsFrom: string | null;
  prevGuestsCounted: boolean;
  belowEbitda: { depreciation: number; interest: number };
};

type CashMonth = { month: string; endBalance: number; operating: number; investing: number; financing: number; net: number };

export type CashReport = {
  asOf: string;
  onHand: number;
  accounts: { name: string; balance: number }[];
  owed: { name: string; balance: number }[];
  months: CashMonth[];
  current: CashMonth; // the month in progress, so far; endBalance is today's cash
  avg3: number | null; // operating cash flow, last 3 full months
  lastMonth: { month: string; operating: number; net: number } | null;
};

export type MoneyReport = ProfitReport | RevenueReport | CostsReport | CashReport;

// ── Shared ──────────────────────────────────────────────────────────────────
const ym = (d: string) => String(d).slice(0, 7);

function windowFor(monthCount: number, today: string): Window {
  const lastFull = prevMonth(today.slice(0, 7));
  const months = monthsEnding(lastFull, monthCount).filter((m) => m >= FIRST_MONTH);
  const prev = months.length ? monthsEnding(prevMonth(months[0]), months.length) : [];
  return { months, prev: prev.length && prev[0] >= FIRST_MONTH ? prev : null };
}

async function loadLedger(req: NextRequest, from: string, today: string) {
  const pl = await callRoute<PlReport>(req, plGET, `/api/admin/accounting/reports/pl?start=${from}-01&end=${today}`);
  const byMonth = new Map(pl.months.map((m) => [ym(m.period_month), m]));
  const lines = pl.lines.map((l) => ({ ...l, month: ym(l.period_month), amount: Number(l.amount) }));
  const lineSum = (month: string, pick: (code: string, type: string) => boolean) =>
    lines.filter((l) => l.month === month && pick(l.code, l.type)).reduce((s, l) => s + l.amount, 0);
  const revenue = (m: string) => Number(byMonth.get(m)?.revenue ?? 0);
  return { pl, byMonth, lines, lineSum, revenue };
}
type Ledger = Awaited<ReturnType<typeof loadLedger>>;

function monthTotals(led: Ledger, months: string[]): Totals {
  const t: Totals = { revenue: 0, cogs: 0, grossProfit: 0, labor: 0, rent: 0, marketing: 0, otherOpex: 0, ebitda: 0, netIncome: 0 };
  for (const month of months) {
    const m = led.byMonth.get(month);
    const opex = Number(m?.operating_expenses ?? 0);
    const labor = led.lineSum(month, (c) => LABOR.has(c));
    const rent = led.lineSum(month, (c) => c === RENT);
    const marketing = led.lineSum(month, (c) => c === MARKETING);
    t.revenue += Number(m?.revenue ?? 0);
    t.cogs += Number(m?.cogs ?? 0);
    t.grossProfit += Number(m?.gross_profit ?? 0);
    t.labor += labor;
    t.rent += rent;
    t.marketing += marketing;
    t.otherOpex += opex - labor - rent - marketing;
    t.ebitda += Number(m?.ebitda ?? 0);
    t.netIncome += Number(m?.net_income ?? 0);
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, round2(v)])) as Totals;
}

/** Seats that sat (by visit month) and bookings made (by booking month). */
async function bookingCounts(today: string) {
  const all = await loadBookings();
  const seats = new Map<string, number>(), sat = new Map<string, number>(), made = new Map<string, number>();
  for (const b of all) {
    if (b.status !== "confirmed") continue;
    seats.set(b.date.slice(0, 7), (seats.get(b.date.slice(0, 7)) ?? 0) + b.party_size);
    if (b.date <= today) sat.set(b.date.slice(0, 7), (sat.get(b.date.slice(0, 7)) ?? 0) + b.party_size);
    made.set(b.made.slice(0, 7), (made.get(b.made.slice(0, 7)) ?? 0) + 1);
  }
  return {
    seats: (m: string) => seats.get(m) ?? 0,
    // Through today only, so the month in progress is not divided by guests
    // who are booked but have not visited (or paid) yet.
    sat: (m: string) => sat.get(m) ?? 0,
    made: (m: string) => made.get(m) ?? 0,
    counted: (m: string) => m >= BOOKINGS_FROM,
  };
}

const lastYearOf = (m: string) => `${Number(m.slice(0, 4)) - 1}${m.slice(4)}`;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

// ── Profit ──────────────────────────────────────────────────────────────────
type Projections = { projectionVsActual: { period_month: string; proj_revenue: number | null; proj_ebitda: number | null }[] };
type Sales = {
  daily: { date: string; netSales: number }[];
  orderStats: { totalOrders: number; avgOrderValue: number | null; avgItemsPerOrder: number; totalItems: number };
  topItems: { name: string; revenue: number; quantity: number }[];
  dailyOrderStats: { date: string; orders: number; items: number }[];
};
type Seasonality = { rows: { period_month: string; revenue: number }[] };

export async function buildProfitReport(req: NextRequest, monthCount: number): Promise<ProfitReport> {
  const today = todayInDenverYmd();
  const current = today.slice(0, 7);
  const lastFull = prevMonth(current);
  const w = windowFor(monthCount, today);
  // Ledger from 12 months before the window, for "same month last year" and
  // the rolling margin; the P&L view is small.
  const from = monthsEnding(w.months[0] ?? lastFull, 13)[0];
  const dom = Number(today.slice(8, 10));
  const prevSamePointEnd = `${lastFull}-${String(Math.min(dom, daysInMonth(lastFull))).padStart(2, "0")}`;

  const [led, projections, recentSales, seasonality] = await Promise.all([
    loadLedger(req, from, today),
    callRoute<Projections>(req, projectionsGET, "/api/admin/accounting/projections"),
    callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${lastFull}-01&end=${today}`),
    callRoute<Seasonality>(req, seasonalityGET, "/api/admin/accounting/reports/seasonality"),
  ]);
  const targetFor = (month: string): Target => {
    const t = projections.projectionVsActual.find((r) => ym(r.period_month) === month);
    return t ? { revenue: t.proj_revenue == null ? null : Number(t.proj_revenue), ebitda: t.proj_ebitda == null ? null : Number(t.proj_ebitda) } : null;
  };
  const seasonal = new Map(seasonality.rows.map((r) => [ym(r.period_month), Number(r.revenue)]));
  const revenueLY = (m: string) => {
    const ly = lastYearOf(m);
    if (ly < FIRST_MONTH) return null;
    return round2(led.byMonth.has(ly) ? led.revenue(ly) : seasonal.get(ly) ?? 0);
  };

  const row = (month: string): ProfitMonth => {
    const m = led.byMonth.get(month);
    const t = monthTotals(led, [month]);
    const roll = monthsEnding(month, 3).filter((k) => k >= FIRST_MONTH);
    const rRev = roll.reduce((s, k) => s + led.revenue(k), 0);
    const rGp = roll.reduce((s, k) => s + Number(led.byMonth.get(k)?.gross_profit ?? 0), 0);
    return {
      month,
      revenue: t.revenue,
      cogs: t.cogs,
      grossProfit: t.grossProfit,
      grossMargin: ratio(t.grossProfit, t.revenue),
      grossMargin3: ratio(rGp, rRev),
      labor: t.labor,
      rent: t.rent,
      marketing: t.marketing,
      otherOpex: t.otherOpex,
      ebitda: t.ebitda,
      ebitdaMargin: ratio(t.ebitda, t.revenue),
      depreciation: round2(Number(m?.depreciation ?? 0)),
      interest: round2(Number(m?.interest ?? 0)),
      netIncome: t.netIncome,
      revenueLastYear: revenueLY(month),
      target: targetFor(month),
    };
  };
  const months = w.months.map(row);

  // Break-even: operating costs are treated as fixed for the month, COGS and
  // card fees as moving with sales. Last 3 full months, so one odd month
  // does not set it.
  const last3 = monthsEnding(lastFull, 3).filter((k) => k >= FIRST_MONTH);
  const l3 = monthTotals(led, last3);
  const l3Processing = last3.reduce((s, k) => s + led.lineSum(k, (c) => c === PROCESSING), 0);
  const fixedPerMonth = last3.length ? (l3.labor + l3.rent + l3.marketing + l3.otherOpex - l3Processing) / last3.length : 0;
  const variableRate = l3.revenue > 0 ? (l3.cogs + l3Processing) / l3.revenue : 0;

  const cur = led.byMonth.get(current);
  const sumDays = (s: Sales, a: string, b: string) => s.daily.filter((d) => d.date >= a && d.date <= b).reduce((x, d) => x + Number(d.netSales), 0);

  return {
    asOf: today,
    months,
    current: row(current),
    totals: monthTotals(led, w.months),
    prevTotals: w.prev ? monthTotals(led, w.prev) : null,
    breakEven: {
      fixedPerMonth: round2(fixedPerMonth),
      variableRate,
      revenue: variableRate < 1 ? round2(fixedPerMonth / (1 - variableRate)) : null,
      avgRevenue: round2(last3.length ? l3.revenue / last3.length : 0),
    },
    soFar: {
      month: current,
      day: dom,
      daysInMonth: daysInMonth(current),
      revenue: round2(Number(cur?.revenue ?? 0)),
      ebitda: round2(Number(cur?.ebitda ?? 0)),
      square: round2(sumDays(recentSales, `${current}-01`, today)),
      squarePrevSamePoint: round2(sumDays(recentSales, `${lastFull}-01`, prevSamePointEnd)),
      lastMonthRevenue: round2(led.revenue(lastFull)),
      lastYearRevenue: revenueLY(current),
      target: targetFor(current),
    },
  };
}

// ── Revenue ─────────────────────────────────────────────────────────────────
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export async function buildRevenueReport(req: NextRequest, monthCount: number): Promise<RevenueReport> {
  const today = todayInDenverYmd();
  const w = windowFor(monthCount, today);
  const first = (w.prev ?? w.months)[0] ?? prevMonth(today.slice(0, 7));
  const from = [monthsEnding(w.months[0] ?? first, 13)[0], first].sort()[0];
  const salesFrom = `${w.months[0]}-01`;
  const salesTo = addDays(`${today.slice(0, 7)}-01`, -1);
  const current = today.slice(0, 7);

  const [led, counts, sales, prevSales, allSquare] = await Promise.all([
    loadLedger(req, from, today),
    bookingCounts(today),
    callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${salesFrom}&end=${salesTo}`),
    w.prev ? callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${w.prev[0]}-01&end=${addDays(salesFrom, -1)}`) : Promise.resolve(null),
    // Through today, so the month in progress has its Square sales too.
    callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${(w.prev ?? w.months)[0]}-01&end=${today}`),
  ]);

  const squareByMonth = new Map<string, number>();
  for (const d of allSquare.daily) squareByMonth.set(d.date.slice(0, 7), (squareByMonth.get(d.date.slice(0, 7)) ?? 0) + Number(d.netSales));
  const revenueLines = led.lines.filter((l) => l.type === "revenue");
  const accountNames = new Map(revenueLines.map((l) => [l.code, l.name]));
  const accountSum = (code: string, months: string[]) => revenueLines.filter((l) => l.code === code && months.includes(l.month)).reduce((s, l) => s + l.amount, 0);

  const row = (month: string): RevenueMonth => {
    const revenue = round2(led.revenue(month));
    const byAccount: Record<string, number> = {};
    for (const code of accountNames.keys()) byAccount[code] = round2(accountSum(code, [month]));
    const seats = counts.seats(month), sat = counts.sat(month);
    const ly = lastYearOf(month);
    return {
      month,
      revenue,
      byAccount,
      square: round2(squareByMonth.get(month) ?? 0),
      seats,
      bookings: counts.made(month),
      perSeat: counts.counted(month) && sat > 0 ? round2(revenue / sat) : null,
      revenueLastYear: ly >= FIRST_MONTH && led.byMonth.has(ly) ? round2(led.revenue(ly)) : null,
    };
  };
  const months = w.months.map(row);
  const totalsOf = (ms: string[]) => ({
    revenue: round2(ms.reduce((s, m) => s + led.revenue(m), 0)),
    seats: ms.reduce((s, m) => s + counts.seats(m), 0),
    bookings: ms.reduce((s, m) => s + counts.made(m), 0),
    square: round2(ms.reduce((s, m) => s + (squareByMonth.get(m) ?? 0), 0)),
  });

  // Square, in the window: weekday averages per trading day (a sum would
  // favour whichever weekday the range happens to hold more of).
  const orderDays = new Map(allSquare.dailyOrderStats.map((d) => [d.date, d]));
  const dow = DOW.map((day) => ({ day, total: 0, days: 0 }));
  for (const d of sales.daily) {
    if (!orderDays.get(d.date)?.orders) continue;
    const i = new Date(d.date + "T12:00:00Z").getUTCDay();
    dow[i].total += Number(d.netSales);
    dow[i].days += 1;
  }
  const weekly = new Map<string, { netSales: number; orders: number }>();
  for (const d of allSquare.daily) {
    const dt = new Date(d.date + "T12:00:00Z");
    const monday = addDays(d.date, -((dt.getUTCDay() + 6) % 7));
    const row = weekly.get(monday) ?? { netSales: 0, orders: 0 };
    row.netSales += Number(d.netSales);
    row.orders += orderDays.get(d.date)?.orders ?? 0;
    weekly.set(monday, row);
  }
  const squareTotal = (s: Sales) => round2(s.daily.reduce((a, d) => a + Number(d.netSales), 0));

  return {
    asOf: today,
    months,
    current: row(current),
    accounts: [...accountNames].map(([code, name]) => ({
      code,
      name,
      total: round2(accountSum(code, w.months)),
      prevTotal: w.prev ? round2(accountSum(code, w.prev)) : null,
    })).filter((a) => Math.abs(a.total) >= 1 || Math.abs(a.prevTotal ?? 0) >= 1).sort((a, b) => b.total - a.total),
    totals: totalsOf(w.months),
    prevTotals: w.prev ? totalsOf(w.prev) : null,
    guestsFrom: w.months.find((m) => counts.counted(m)) ?? null,
    prevGuestsCounted: !!w.prev && w.prev.every((m) => counts.counted(m)),
    square: {
      from: salesFrom,
      to: salesTo,
      total: squareTotal(sales),
      orders: sales.orderStats.totalOrders,
      items: sales.orderStats.totalItems,
      avgOrder: sales.orderStats.avgOrderValue || null,
      itemsPerOrder: sales.orderStats.totalOrders ? sales.orderStats.avgItemsPerOrder : null,
      prev: prevSales ? {
        total: squareTotal(prevSales),
        orders: prevSales.orderStats.totalOrders,
        avgOrder: prevSales.orderStats.avgOrderValue || null,
        itemsPerOrder: prevSales.orderStats.totalOrders ? prevSales.orderStats.avgItemsPerOrder : null,
      } : null,
      topItems: sales.topItems.slice(0, 12),
      byWeekday: dow.map((d) => ({ day: d.day, days: d.days, total: round2(d.total), avgPerDay: d.days ? round2(d.total / d.days) : 0 })),
      // Monday-to-Sunday weeks from the start of the range through today; the
      // week in progress is flagged so the chart can draw it lighter.
      weekly: [...weekly].filter(([week]) => week >= salesFrom).sort(([a], [b]) => a.localeCompare(b)).map(([week, v]) => ({ week, netSales: round2(v.netSales), orders: v.orders, partial: addDays(week, 6) >= today })),
    },
  };
}

// ── Costs ───────────────────────────────────────────────────────────────────
function groupOf(code: string, type: string): string {
  if (type === "cogs") return "Supplies used (COGS)";
  if (LABOR.has(code)) return "Labor";
  if (code === RENT) return "Rent";
  if (code === MARKETING) return "Marketing";
  if (code === PROCESSING) return "Card fees";
  return "Everything else";
}

export async function buildCostsReport(req: NextRequest, monthCount: number): Promise<CostsReport> {
  const today = todayInDenverYmd();
  const w = windowFor(monthCount, today);
  const first = (w.prev ?? w.months)[0] ?? prevMonth(today.slice(0, 7));
  const from = monthsEnding(first, 3)[0];
  const [led, counts] = await Promise.all([loadLedger(req, from, today), bookingCounts(today)]);

  const costLines = led.lines.filter((l) => (l.type === "cogs" || l.type === "expense") && l.code !== DEPRECIATION && l.code !== INTEREST);
  const sumWhere = (months: string[], pick: (code: string, type: string) => boolean) =>
    costLines.filter((l) => months.includes(l.month) && pick(l.code, l.type)).reduce((s, l) => s + l.amount, 0);

  const row = (month: string): CostsMonth => {
    const revenue = led.revenue(month);
    const g = (name: string) => round2(sumWhere([month], (c, t) => groupOf(c, t) === name));
    const cogs = g("Supplies used (COGS)"), labor = g("Labor"), rent = g("Rent"), marketing = g("Marketing"), processing = g("Card fees"), other = g("Everything else");
    const roll = monthsEnding(month, 3).filter((k) => k >= FIRST_MONTH);
    const rRev = roll.reduce((s, k) => s + led.revenue(k), 0);
    const rCogs = sumWhere(roll, (_c, t) => t === "cogs");
    const seats = counts.seats(month), bookings = counts.made(month);
    return {
      month,
      revenue: round2(revenue),
      cogs, labor, rent, marketing, processing, other,
      total: round2(cogs + labor + rent + marketing + processing + other),
      laborPct: ratio(labor, revenue),
      cogsPct3: ratio(rCogs, rRev),
      marketingPct: ratio(marketing, revenue),
      seats,
      laborPerSeat: counts.counted(month) && seats > 0 ? round2(labor / seats) : null,
      bookings,
      marketingPerBooking: counts.counted(month) && bookings > 0 ? round2(marketing / bookings) : null,
    };
  };
  const months = w.months.map(row);

  const revenueIn = (ms: string[]) => ms.reduce((s, m) => s + led.revenue(m), 0);
  const windowRevenue = revenueIn(w.months);
  const lastMonth = w.months[w.months.length - 1];
  const codes = new Map<string, { name: string; type: string }>();
  for (const l of costLines) codes.set(l.code, { name: l.name, type: l.type });
  const accounts = [...codes].map(([code, { name, type }]) => {
    const total = sumWhere(w.months, (c) => c === code);
    return {
      code,
      name,
      group: groupOf(code, type),
      total: round2(total),
      avgPerMonth: round2(w.months.length ? total / w.months.length : 0),
      pctOfRevenue: ratio(total, windowRevenue),
      lastMonth: round2(sumWhere([lastMonth], (c) => c === code)),
      thisMonth: round2(sumWhere([today.slice(0, 7)], (c) => c === code)),
      prevTotal: w.prev ? round2(sumWhere(w.prev, (c) => c === code)) : null,
    };
  }).filter((a) => Math.abs(a.total) >= 1 || Math.abs(a.thisMonth) >= 1 || Math.abs(a.prevTotal ?? 0) >= 1).sort((a, b) => b.total - a.total);

  const totalsOf = (ms: string[]) => ({
    costs: round2(sumWhere(ms, () => true)),
    revenue: round2(revenueIn(ms)),
    labor: round2(sumWhere(ms, (c) => LABOR.has(c))),
    cogs: round2(sumWhere(ms, (_c, t) => t === "cogs")),
    rent: round2(sumWhere(ms, (c) => c === RENT)),
    marketing: round2(sumWhere(ms, (c) => c === MARKETING)),
    seats: ms.reduce((s, m) => s + counts.seats(m), 0),
    bookings: ms.reduce((s, m) => s + counts.made(m), 0),
  });
  const below = (code: string) => round2(led.lines.filter((l) => l.code === code && w.months.includes(l.month)).reduce((s, l) => s + l.amount, 0));

  return {
    asOf: today,
    months,
    current: row(today.slice(0, 7)),
    accounts,
    totals: totalsOf(w.months),
    prevTotals: w.prev ? totalsOf(w.prev) : null,
    guestsFrom: w.months.find((m) => counts.counted(m)) ?? null,
    prevGuestsCounted: !!w.prev && w.prev.every((m) => counts.counted(m)),
    belowEbitda: { depreciation: below(DEPRECIATION), interest: below(INTEREST) },
  };
}

// ── Cash ────────────────────────────────────────────────────────────────────
type CashflowRows = { rows: { period_month: string; activity: string; net_change: number }[] };
type BalanceRows = { rows: { code: string; name: string; type: string; balance: number }[] };

export async function buildCashReport(req: NextRequest, monthCount: number): Promise<CashReport> {
  const today = todayInDenverYmd();
  const w = windowFor(monthCount, today);
  const lastFull = prevMonth(today.slice(0, 7));
  const monthEnd = (m: string) => `${m}-${String(daysInMonth(m)).padStart(2, "0")}`;

  const [cashflow, balance, ...ends] = await Promise.all([
    callRoute<CashflowRows>(req, cashflowGET, "/api/admin/accounting/reports/cash-flow"),
    callRoute<BalanceRows>(req, balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${today}`),
    // The balance sheet as of each month end: the real closing cash, not a
    // running total that would drift if a month were ever re-booked.
    ...w.months.map((m) => callRoute<BalanceRows>(req, balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${monthEnd(m)}`)),
  ]);
  const cashOf = (b: BalanceRows) => round2(b.rows.filter((r) => r.type === "asset" && CASH_CODES.includes(String(r.code))).reduce((s, r) => s + Number(r.balance), 0));

  const flow = new Map<string, { operating: number; investing: number; financing: number }>();
  for (const r of cashflow.rows) {
    const k = ym(r.period_month);
    const row = flow.get(k) ?? { operating: 0, investing: 0, financing: 0 };
    if (r.activity === "operating" || r.activity === "investing" || r.activity === "financing") row[r.activity] += Number(r.net_change);
    flow.set(k, row);
  }
  const months = w.months.map((month, i) => {
    const f = flow.get(month) ?? { operating: 0, investing: 0, financing: 0 };
    return {
      month,
      endBalance: cashOf(ends[i]),
      operating: round2(f.operating),
      investing: round2(f.investing),
      financing: round2(f.financing),
      net: round2(f.operating + f.investing + f.financing),
    };
  });
  const last3 = monthsEnding(lastFull, 3).map((k) => flow.get(k)?.operating).filter((x): x is number => x != null);
  const lf = flow.get(lastFull);
  const cf = flow.get(today.slice(0, 7)) ?? { operating: 0, investing: 0, financing: 0 };

  const bal = balance.rows;
  return {
    asOf: today,
    onHand: cashOf(balance),
    accounts: bal.filter((r) => r.type === "asset" && CASH_CODES.includes(String(r.code))).map((r) => ({ name: r.name, balance: round2(Number(r.balance)) })),
    owed: bal.filter((r) => r.type === "liability" && Math.abs(Number(r.balance)) >= 1).map((r) => ({ name: r.name, balance: round2(Number(r.balance)) })).sort((a, b) => b.balance - a.balance),
    months,
    current: {
      month: today.slice(0, 7),
      endBalance: cashOf(balance),
      operating: round2(cf.operating),
      investing: round2(cf.investing),
      financing: round2(cf.financing),
      net: round2(cf.operating + cf.investing + cf.financing),
    },
    avg3: last3.length ? round2(last3.reduce((a, b) => a + b, 0) / last3.length) : null,
    lastMonth: lf ? { month: lastFull, operating: round2(lf.operating), net: round2(lf.operating + lf.investing + lf.financing) } : null,
  };
}

export async function buildMoneyReport(req: NextRequest, part: MoneyPart, monthCount: number): Promise<MoneyReport> {
  switch (part) {
    case "revenue": return buildRevenueReport(req, monthCount);
    case "costs": return buildCostsReport(req, monthCount);
    case "cash": return buildCashReport(req, monthCount);
    default: return buildProfitReport(req, monthCount);
  }
}
