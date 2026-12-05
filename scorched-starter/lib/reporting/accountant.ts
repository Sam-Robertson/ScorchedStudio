// lib/reporting/accountant.ts (server-only)
//
// "For the accountant": the ledger detail the other report pages leave out
// on purpose. Monthly P&L with every line, every expense account by month,
// the balance sheet as of any date, cash flow by activity, the lender's
// trailing-12 debt coverage, and normalized EBITDA. Everything comes from the
// existing accounting report routes, called in process.
import { NextRequest } from "next/server";
import { GET as plGET } from "@/app/api/admin/accounting/reports/pl/route";
import { GET as cashflowGET } from "@/app/api/admin/accounting/reports/cash-flow/route";
import { GET as balanceGET } from "@/app/api/admin/accounting/reports/balance-sheet/route";
import { GET as projectionsGET } from "@/app/api/admin/accounting/projections/route";
import { GET as normalizedGET } from "@/app/api/admin/accounting/reports/normalized/route";
import { callRoute, monthsEnding, round2, todayInDenverYmd, type PlReport } from "@/lib/reporting/common";

const LABOR = new Set(["6000", "6010"]);

export type AccountantReport = {
  asOf: string; // today
  balanceAsOf: string;
  currentMonth: string;
  months: string[]; // oldest first; the last may be the month in progress
  pl: {
    month: string;
    revenue: number;
    cogs: number;
    labor: number;
    grossProfit: number;
    opex: number; // operating expenses including labor
    ebitda: number;
    depreciation: number;
    interest: number;
    netIncome: number;
  }[];
  accounts: { code: string; name: string; type: string; byMonth: Record<string, number>; total: number }[];
  balance: { code: string; name: string; type: string; balance: number }[];
  cashflow: { month: string; operating: number; investing: number; financing: number; net: number }[];
  dscr: { month: string; ebitdaTtm: number; debtServiceTtm: number; dscr: number | null }[];
  normalized: { month: string; ebitda: number; adjustments: number; normalized: number }[];
  adjustments: { month: string; label: string; amount: number; note: string | null; include: boolean }[];
};

type CashflowRows = { rows: { period_month: string; activity: string; net_change: number }[] };
type BalanceRows = { asOf: string; rows: { code: string; name: string; type: string; balance: number }[] };
type Projections = { dscr: { period_month: string; ebitda_ttm: number; debt_service_ttm: number; dscr_ttm: number | null }[] };
type Normalized = {
  normalized: { period_month: string; ebitda: number; adjustments: number; ebitda_normalized: number }[];
  adjustments: { period_month: string; label: string; amount: number; note: string | null; include: boolean | null }[];
};

const ym = (d: string) => String(d).slice(0, 7);

/** monthCount null means every month the ledger has. */
export async function buildAccountantReport(req: NextRequest, monthCount: number | null, balanceAsOf: string | null): Promise<AccountantReport> {
  const today = todayInDenverYmd();
  const current = today.slice(0, 7);
  const asOf = balanceAsOf && /^\d{4}-\d{2}-\d{2}$/.test(balanceAsOf) && balanceAsOf <= today ? balanceAsOf : today;
  const plPath = monthCount
    ? `/api/admin/accounting/reports/pl?start=${monthsEnding(current, monthCount)[0]}-01&end=${today}`
    : "/api/admin/accounting/reports/pl";

  const [pl, cashflow, balance, projections, normalized] = await Promise.all([
    callRoute<PlReport>(req, plGET, plPath),
    callRoute<CashflowRows>(req, cashflowGET, "/api/admin/accounting/reports/cash-flow"),
    callRoute<BalanceRows>(req, balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${asOf}`),
    callRoute<Projections>(req, projectionsGET, "/api/admin/accounting/projections"),
    callRoute<Normalized>(req, normalizedGET, "/api/admin/accounting/reports/normalized"),
  ]);

  const ledgerMonths = [...new Set(pl.months.map((m) => ym(m.period_month)))].sort();
  const months = monthCount ? monthsEnding(current, monthCount).filter((m) => ledgerMonths.includes(m) || m === current) : ledgerMonths;
  const inWindow = (m: string) => months.includes(m);

  const labor = (m: string) => pl.lines.filter((l) => ym(l.period_month) === m && LABOR.has(l.code)).reduce((s, l) => s + Number(l.amount), 0);
  const plRows = months.map((month) => {
    const r = pl.months.find((x) => ym(x.period_month) === month);
    return {
      month,
      revenue: round2(Number(r?.revenue ?? 0)),
      cogs: round2(Number(r?.cogs ?? 0)),
      labor: round2(labor(month)),
      grossProfit: round2(Number(r?.gross_profit ?? 0)),
      opex: round2(Number(r?.operating_expenses ?? 0)),
      ebitda: round2(Number(r?.ebitda ?? 0)),
      depreciation: round2(Number(r?.depreciation ?? 0)),
      interest: round2(Number(r?.interest ?? 0)),
      netIncome: round2(Number(r?.net_income ?? 0)),
    };
  });

  // Every cost account by month (revenue accounts too, so the table reconciles).
  const acc = new Map<string, AccountantReport["accounts"][number]>();
  for (const l of pl.lines) {
    const m = ym(l.period_month);
    if (!inWindow(m)) continue;
    const a = acc.get(l.code) ?? { code: l.code, name: l.name, type: l.type, byMonth: {}, total: 0 };
    a.byMonth[m] = round2((a.byMonth[m] ?? 0) + Number(l.amount));
    a.total = round2(a.total + Number(l.amount));
    acc.set(l.code, a);
  }
  const typeOrder: Record<string, number> = { revenue: 0, cogs: 1, expense: 2 };
  const accounts = [...acc.values()].sort((a, b) => (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9) || a.code.localeCompare(b.code));

  const cf = new Map<string, { operating: number; investing: number; financing: number }>();
  for (const r of cashflow.rows) {
    const m = ym(r.period_month);
    const cur = cf.get(m) ?? { operating: 0, investing: 0, financing: 0 };
    if (r.activity === "operating" || r.activity === "investing" || r.activity === "financing") cur[r.activity] += Number(r.net_change);
    cf.set(m, cur);
  }
  const cashflowRows = [...cf].filter(([m]) => inWindow(m)).sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({
    month, operating: round2(v.operating), investing: round2(v.investing), financing: round2(v.financing), net: round2(v.operating + v.investing + v.financing),
  }));

  return {
    asOf: today,
    balanceAsOf: balance.asOf ?? asOf,
    currentMonth: current,
    months,
    pl: plRows,
    accounts,
    balance: balance.rows.map((r) => ({ code: String(r.code), name: r.name, type: r.type, balance: round2(Number(r.balance)) })),
    cashflow: cashflowRows,
    dscr: projections.dscr.filter((d) => inWindow(ym(d.period_month))).map((d) => ({
      month: ym(d.period_month), ebitdaTtm: round2(Number(d.ebitda_ttm)), debtServiceTtm: round2(Number(d.debt_service_ttm)), dscr: d.dscr_ttm == null ? null : Number(d.dscr_ttm),
    })),
    normalized: normalized.normalized.filter((n) => inWindow(ym(n.period_month))).map((n) => ({
      month: ym(n.period_month), ebitda: round2(Number(n.ebitda)), adjustments: round2(Number(n.adjustments)), normalized: round2(Number(n.ebitda_normalized)),
    })),
    adjustments: normalized.adjustments.map((a) => ({ month: ym(a.period_month), label: a.label, amount: round2(Number(a.amount)), note: a.note, include: a.include !== false })),
  };
}
