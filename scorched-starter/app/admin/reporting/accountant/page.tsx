"use client";

// For the accountant: the ledger detail the other report pages leave out.
// Data from /api/admin/reporting/accountant (lib/reporting/accountant.ts).

import Link from "next/link";
import { useState } from "react";
import { vulfMono } from "@/app/fonts";
import {
  Card, ChipGroup, DataTable, Fine, Filters, FilterDivider, ReportBody, ReportPage, SectionTitle,
  money0, monthLabel, useReport,
} from "@/components/admin/reporting/ui";
import type { AccountantReport } from "@/lib/reporting/accountant";

const RANGES: { value: string; label: string }[] = [
  { value: "6", label: "6 months" },
  { value: "12", label: "12 months" },
  { value: "all", label: "All" },
];
const DSCR_MIN = 1.25;
// Rounds sub-dollar residue to $0 so a -$0.20 line never shows as "-$0".
const m0 = (n: number) => money0(Math.abs(n) < 0.5 ? 0 : n);

export default function AccountantPage() {
  const [months, setMonths] = useState("6");
  const [asOf, setAsOf] = useState("");
  const qs = new URLSearchParams({ months });
  if (asOf) qs.set("asOf", asOf);
  const { data, error, loading } = useReport<AccountantReport>(`/api/admin/reporting/accountant?${qs}`);

  const label = (m: string) => (data && m === data.currentMonth ? `${monthLabel(m)} (so far)` : monthLabel(m));
  const red = (n: number) => <span className={n < 0 ? "text-red-600" : undefined}>{m0(n)}</span>;

  return (
    <ReportPage
      title="For the accountant"
      intro={<>The detail behind the Financials pages: the full monthly P&L, every account by month, the balance sheet, cash flow, lender coverage and normalized EBITDA. The books themselves are in <Link href="/admin/accounting" className="text-[#884A20] hover:underline">Accounting</Link>.</>}
    >
      <Filters>
        <ChipGroup options={RANGES} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && (
          <>
            <SectionTitle sub="Cash-basis ledger. Gross profit is revenue less cost of goods; EBITDA is gross profit less operating expenses (labor included); net income is after depreciation and interest. The current month is still filling in.">Monthly P&L</SectionTitle>
            <Card className="mb-6">
              <DataTable
                head={["Month", "Revenue", "COGS", "Gross profit", "Labor", "Opex (incl. labor)", "EBITDA", "Depreciation", "Interest", "Net income"]}
                rows={[...data.pl].reverse().map((r) => [label(r.month), m0(r.revenue), m0(r.cogs), m0(r.grossProfit), m0(r.labor), m0(r.opex), red(r.ebitda), m0(r.depreciation), m0(r.interest), red(r.netIncome)])}
                foot={(() => {
                  const s = (k: keyof AccountantReport["pl"][number]) => data.pl.reduce((a, r) => a + (r[k] as number), 0);
                  return ["Total", m0(s("revenue")), m0(s("cogs")), m0(s("grossProfit")), m0(s("labor")), m0(s("opex")), red(s("ebitda")), m0(s("depreciation")), m0(s("interest")), red(s("netIncome"))];
                })()}
              />
            </Card>

            <SectionTitle sub="Every ledger account with activity in the range, by month. Negative revenue lines are refunds; negative cost lines are credits.">Accounts by month</SectionTitle>
            <Card className="mb-6">
              <DataTable
                head={["Account", ...data.months.map(label), "Total"]}
                rows={data.accounts.map((a) => [
                  <span key={a.code} className="whitespace-nowrap"><span className={`${vulfMono.className} text-[10px] text-neutral-500 mr-1.5`}>{a.code}</span>{a.name}</span>,
                  ...data.months.map((m) => (a.byMonth[m] ? m0(a.byMonth[m]) : <span key={m} className="text-neutral-400">--</span>)),
                  <strong key="t">{m0(a.total)}</strong>,
                ])}
              />
            </Card>

            <SectionTitle sub="Balances from the cash-basis ledger as of the date chosen.">Balance sheet</SectionTitle>
            <Card className="mb-6" action={
              <label className="flex items-center gap-2 text-xs text-neutral-600">
                As of
                <input
                  type="date"
                  value={asOf || data.balanceAsOf}
                  max={data.asOf}
                  onChange={(e) => setAsOf(e.target.value)}
                  className="rounded-lg border border-black/15 bg-white px-2 py-1 text-xs text-neutral-900"
                />
                <FilterDivider />
                {asOf && <button type="button" className="text-[#884A20] hover:underline" onClick={() => setAsOf("")}>Today</button>}
              </label>
            } title={`As of ${new Date(data.balanceAsOf + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}`}>
              <div className="grid gap-6 lg:grid-cols-3">
                {(["asset", "liability", "equity"] as const).map((type) => {
                  const rows = data.balance.filter((r) => r.type === type);
                  return (
                    <DataTable
                      key={type}
                      head={[type === "asset" ? "Assets" : type === "liability" ? "Liabilities" : "Equity", "Balance"]}
                      rows={rows.map((r) => [<span key={r.code}><span className={`${vulfMono.className} text-[10px] text-neutral-500 mr-1.5`}>{r.code}</span>{r.name}</span>, m0(r.balance)])}
                      foot={["Total", m0(rows.reduce((s, r) => s + r.balance, 0))]}
                    />
                  );
                })}
              </div>
              <Fine>Assets less liabilities ({m0(data.balance.filter((r) => r.type === "asset").reduce((s, r) => s + r.balance, 0) - data.balance.filter((r) => r.type === "liability").reduce((s, r) => s + r.balance, 0))}) differs from equity by the profit or loss not yet closed into equity.</Fine>
            </Card>

            <SectionTitle sub="Net change in cash by activity. Operating is running the studio; investing is equipment and deposits; financing is loans and owner money.">Cash flow by month</SectionTitle>
            <Card className="mb-6">
              <DataTable
                head={["Month", "Operating", "Investing", "Financing", "Net change"]}
                rows={[...data.cashflow].reverse().map((r) => [label(r.month), red(r.operating), red(r.investing), red(r.financing), <strong key="n">{red(r.net)}</strong>])}
                foot={["Total", ...(["operating", "investing", "financing", "net"] as const).map((k) => red(data.cashflow.reduce((s, r) => s + r[k], 0)))]}
              />
            </Card>

            <SectionTitle sub={`Debt service coverage: trailing 12-month EBITDA divided by trailing 12-month loan payments (principal plus interest). Above 1.0 covers the debt; lenders usually want ${DSCR_MIN} or more. It stays negative while trailing EBITDA is negative, whatever the payments are, and only matters when talking to a lender.`}>Lender view</SectionTitle>
            <Card className="mb-6">
              <DataTable
                head={["Month", "EBITDA, last 12 months", "Loan payments, last 12 months", "Coverage"]}
                rows={[...data.dscr].reverse().map((d) => [
                  label(d.month),
                  red(d.ebitdaTtm),
                  m0(d.debtServiceTtm),
                  d.dscr == null ? <span className="text-neutral-400">no payments yet</span> : <span className={d.dscr >= DSCR_MIN ? "text-green-700" : "text-red-600"}>{d.dscr.toFixed(2)}x</span>,
                ])}
              />
            </Card>

            <SectionTitle sub="EBITDA with one-off items added back (for example an owner expense or a one-time repair), kept apart from the ledger so the base numbers never change.">Normalized EBITDA</SectionTitle>
            <Card className="mb-6" action={<Link href="/admin/reporting/inputs" className="text-xs text-[#884A20] hover:underline whitespace-nowrap">Add an adjustment</Link>}>
              <DataTable
                head={["Month", "EBITDA", "Adjustments", "Normalized"]}
                rows={[...data.normalized].reverse().map((n) => [label(n.month), red(n.ebitda), n.adjustments ? m0(n.adjustments) : <span className="text-neutral-400">--</span>, red(n.normalized)])}
              />
              <div className="mt-4">
                <p className="font-semibold text-sm text-neutral-900 mb-1">Adjustments</p>
                {data.adjustments.length === 0 ? (
                  <p className="text-sm text-neutral-500">None entered yet.</p>
                ) : (
                  <DataTable
                    head={["Month", "Label", "Amount", "Counted"]}
                    rows={data.adjustments.map((a, i) => [monthLabel(a.month), <span key={i}>{a.label}{a.note && <span className="block text-xs text-neutral-500">{a.note}</span>}</span>, m0(a.amount), a.include ? "Yes" : "No"])}
                  />
                )}
              </div>
            </Card>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}
