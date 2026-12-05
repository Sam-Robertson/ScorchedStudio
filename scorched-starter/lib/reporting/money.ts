// lib/reporting/money.ts (server-only)
//
// The Money report: full ledger months only (the month in progress is shown
// on its own as "so far", never mixed into a trend), targets, where the money
// goes, cash and how long it lasts, and what sells in the studio (Square).
//
// Cost of goods is booked when supplies are bought, not when they are used,
// so one month's gross margin can swing from 70% to 97% on purchase timing
// alone. The margin here is also shown as a 3-month rolling figure, labelled
// as such; the raw monthly COGS stays on the accountant page.
import { NextRequest } from "next/server";
import { GET as plGET } from "@/app/api/admin/accounting/reports/pl/route";
import { GET as cashflowGET } from "@/app/api/admin/accounting/reports/cash-flow/route";
import { GET as balanceGET } from "@/app/api/admin/accounting/reports/balance-sheet/route";
import { GET as projectionsGET } from "@/app/api/admin/accounting/projections/route";
import { GET as salesGET } from "@/app/api/admin/accounting/reports/sales/route";
import { GET as seasonalityGET } from "@/app/api/admin/accounting/reports/seasonality/route";
import { addDays, callRoute, daysInMonth, monthsEnding, prevMonth, round2, todayInDenverYmd, type PlReport } from "@/lib/reporting/common";

// Ledger accounts the cost groups are built from (supabase-accounting-setup.sql).
const LABOR = new Set(["6000", "6010"]);
const MARKETING = "6200";
const RENT = "6100";

export type MoneyMonth = {
  month: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number | null; // this month alone
  grossMargin3: number | null; // rolling 3 months, smooths purchase timing
  labor: number;
  rent: number;
  marketing: number;
  otherOpex: number;
  ebitda: number;
  netIncome: number;
  target: { revenue: number | null; ebitda: number | null } | null;
};

export type MoneyReport = {
  asOf: string;
  months: MoneyMonth[]; // full months, oldest first
  soFar: {
    month: string;
    day: number;
    daysInMonth: number;
    revenue: number; // ledger so far (payouts post with a lag)
    square: number; // Square net sales so far
    squarePrevSamePoint: number; // last month, same day count
    target: { revenue: number | null; ebitda: number | null } | null;
    lastYearRevenue: number | null;
  };
  costs: { label: string; amount: number }[]; // over the selected months, biggest first
  cash: {
    onHand: number;
    accounts: { name: string; balance: number }[];
    owed: { name: string; balance: number }[]; // cards, loans, sales tax, gift cards
    operating: { month: string; amount: number }[]; // operating cash flow, full months
    avg3: number | null; // average of the last 3 full months
  };
  sales: {
    from: string;
    to: string;
    total: number;
    orders: number;
    avgOrder: number | null;
    topItems: { name: string; revenue: number; quantity: number }[];
    byWeekday: { day: string; revenue: number }[];
  };
};

type CashflowRows = { rows: { period_month: string; activity: string; net_change: number }[] };
type BalanceRows = { rows: { code: string; name: string; type: string; balance: number }[] };
type Projections = { projectionVsActual: { period_month: string; proj_revenue: number | null; proj_ebitda: number | null }[] };
type Sales = {
  daily: { date: string; netSales: number }[];
  revenueByDayOfWeek: { day: string; revenue: number }[];
  orderStats: { totalOrders: number; avgOrderValue: number | null };
  topItems: { name: string; revenue: number; quantity: number }[];
};
type Seasonality = { rows: { period_month: string; revenue: number }[] };

export async function buildMoneyReport(req: NextRequest, monthCount: number): Promise<MoneyReport> {
  const today = todayInDenverYmd();
  const current = today.slice(0, 7);
  const lastFull = prevMonth(current);
  const keys = monthsEnding(lastFull, monthCount);
  // Two extra months before the window so the first rolling margin is whole.
  const fetchFrom = monthsEnding(keys[0], 3)[0];
  const salesFrom = `${keys[0]}-01`;
  const dom = Number(today.slice(8, 10));
  const prevSamePointEnd = `${lastFull}-${String(Math.min(dom, daysInMonth(lastFull))).padStart(2, "0")}`;

  const [pl, cashflow, balance, projections, sales, recentSales, seasonality] = await Promise.all([
    callRoute<PlReport>(req, plGET, `/api/admin/accounting/reports/pl?start=${fetchFrom}-01&end=${today}`),
    callRoute<CashflowRows>(req, cashflowGET, "/api/admin/accounting/reports/cash-flow"),
    callRoute<BalanceRows>(req, balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${today}`),
    callRoute<Projections>(req, projectionsGET, "/api/admin/accounting/projections"),
    callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${salesFrom}&end=${addDays(`${current}-01`, -1)}`),
    callRoute<Sales>(req, salesGET, `/api/admin/accounting/reports/sales?start=${lastFull}-01&end=${today}`),
    callRoute<Seasonality>(req, seasonalityGET, "/api/admin/accounting/reports/seasonality"),
  ]);

  const ym = (d: string) => String(d).slice(0, 7);
  const plMonth = new Map(pl.months.map((m) => [ym(m.period_month), m]));
  const lineSum = (month: string, pick: (code: string, type: string) => boolean) =>
    pl.lines.filter((l) => ym(l.period_month) === month && pick(l.code, l.type)).reduce((s, l) => s + Number(l.amount), 0);
  const targetFor = (month: string) => {
    const t = projections.projectionVsActual.find((r) => ym(r.period_month) === month);
    return t ? { revenue: t.proj_revenue == null ? null : Number(t.proj_revenue), ebitda: t.proj_ebitda == null ? null : Number(t.proj_ebitda) } : null;
  };

  const allKeys = [...monthsEnding(keys[0], 3).slice(0, 2), ...keys];
  const months: MoneyMonth[] = keys.map((month) => {
    const m = plMonth.get(month);
    const revenue = Number(m?.revenue ?? 0), cogs = Number(m?.cogs ?? 0), opex = Number(m?.operating_expenses ?? 0);
    const labor = lineSum(month, (c) => LABOR.has(c));
    const rent = lineSum(month, (c) => c === RENT);
    const marketing = lineSum(month, (c) => c === MARKETING);
    const i = allKeys.indexOf(month);
    const window = allKeys.slice(Math.max(0, i - 2), i + 1).map((k) => plMonth.get(k));
    const rRev = window.reduce((s, x) => s + Number(x?.revenue ?? 0), 0);
    const rGp = window.reduce((s, x) => s + Number(x?.gross_profit ?? 0), 0);
    return {
      month,
      revenue: round2(revenue),
      cogs: round2(cogs),
      grossProfit: round2(Number(m?.gross_profit ?? 0)),
      grossMargin: revenue > 0 ? (revenue - cogs) / revenue : null,
      grossMargin3: rRev > 0 ? rGp / rRev : null,
      labor: round2(labor),
      rent: round2(rent),
      marketing: round2(marketing),
      otherOpex: round2(opex - labor - rent - marketing),
      ebitda: round2(Number(m?.ebitda ?? 0)),
      netIncome: round2(Number(m?.net_income ?? 0)),
      target: targetFor(month),
    };
  });

  // Where the money went over the selected months, by account, small ones folded.
  const byAccount = new Map<string, number>();
  for (const l of pl.lines) {
    if (!keys.includes(ym(l.period_month))) continue;
    if (l.type !== "cogs" && l.type !== "expense") continue;
    if (l.code === "7000") continue; // depreciation is not money going out
    const label = LABOR.has(l.code) ? "Labor" : l.type === "cogs" ? "Cost of goods" : l.name;
    byAccount.set(label, (byAccount.get(label) ?? 0) + Number(l.amount));
  }
  const sorted = [...byAccount].map(([label, amount]) => ({ label, amount: round2(amount) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
  const costs = sorted.length > 8 ? [...sorted.slice(0, 7), { label: `Everything else (${sorted.length - 7} accounts)`, amount: round2(sorted.slice(7).reduce((s, c) => s + c.amount, 0)) }] : sorted;

  // Cash.
  const bal = balance.rows;
  const cashAccounts = bal.filter((r) => r.type === "asset" && ["1000", "1100", "1110"].includes(String(r.code)));
  const owed = bal.filter((r) => r.type === "liability" && Math.abs(Number(r.balance)) >= 1).map((r) => ({ name: r.name, balance: round2(Number(r.balance)) }));
  const opByMonth = new Map<string, number>();
  for (const r of cashflow.rows) if (r.activity === "operating") opByMonth.set(ym(r.period_month), (opByMonth.get(ym(r.period_month)) ?? 0) + Number(r.net_change));
  const operating = keys.map((month) => ({ month, amount: round2(opByMonth.get(month) ?? 0) }));
  const last3 = monthsEnding(lastFull, 3).map((k) => opByMonth.get(k)).filter((x): x is number => x != null);

  // Month so far.
  const cur = plMonth.get(current);
  const sumDays = (s: Sales, from: string, to: string) => s.daily.filter((d) => d.date >= from && d.date <= to).reduce((a, d) => a + Number(d.netSales), 0);
  const lastYear = `${Number(current.slice(0, 4)) - 1}${current.slice(4)}`;
  const ly = seasonality.rows.find((r) => ym(r.period_month) === lastYear);

  return {
    asOf: today,
    months,
    soFar: {
      month: current,
      day: dom,
      daysInMonth: daysInMonth(current),
      revenue: round2(Number(cur?.revenue ?? 0)),
      square: round2(sumDays(recentSales, `${current}-01`, today)),
      squarePrevSamePoint: round2(sumDays(recentSales, `${lastFull}-01`, prevSamePointEnd)),
      target: targetFor(current),
      lastYearRevenue: ly ? round2(Number(ly.revenue)) : null,
    },
    costs,
    cash: {
      onHand: round2(cashAccounts.reduce((s, r) => s + Number(r.balance), 0)),
      accounts: cashAccounts.map((r) => ({ name: r.name, balance: round2(Number(r.balance)) })),
      owed,
      operating,
      avg3: last3.length ? round2(last3.reduce((a, b) => a + b, 0) / last3.length) : null,
    },
    sales: {
      from: salesFrom,
      to: addDays(`${current}-01`, -1),
      total: round2(sales.daily.reduce((s, d) => s + Number(d.netSales), 0)),
      orders: sales.orderStats.totalOrders,
      avgOrder: sales.orderStats.avgOrderValue,
      topItems: sales.topItems.slice(0, 8),
      byWeekday: sales.revenueByDayOfWeek,
    },
  };
}
