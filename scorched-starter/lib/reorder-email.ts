// lib/reorder-email.ts
//
// The words of the reorder email, pure so they can be tested. When and to
// whom it goes is lib/reorder-alert.ts.

export type EmailProduct = { name: string; left: number; runsOut: string | null; order: number; isNew: boolean };
export type EmailSupply = { name: string; place: string; level: "low" | "out"; isNew: boolean };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n0 = (n: number) => n.toLocaleString("en-US");
const list = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

/** Null when nothing is new since the last one, so nobody gets the same email twice. */
export function reorderEmail(products: EmailProduct[], supplies: EmailSupply[], siteUrl: string): { subject: string; html: string; text: string } | null {
  const fresh = [...products.filter((p) => p.isNew).map((p) => p.name), ...supplies.filter((s) => s.isNew).map((s) => s.name)];
  if (fresh.length === 0) return null;

  const productLine = (p: EmailProduct) => `${n0(p.left)} left${p.runsOut ? `, gone around ${p.runsOut}` : ""}`;
  const supplyLine = (s: EmailSupply) => `${s.level === "out" ? "Out" : "Low"} at ${s.place}`;
  const row = (name: string, detail: string, right: string, isNew: boolean) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #eee;font-size:14px;"><strong>${esc(name)}</strong>${isNew ? ' <span style="color:#884A20;font-size:12px;">new</span>' : ""}<br><span style="color:#666;font-size:13px;">${esc(detail)}</span></td>
        <td style="padding:10px 0;border-bottom:1px solid #eee;font-size:14px;text-align:right;white-space:nowrap;">${esc(right)}</td>
      </tr>`;
  const table = (title: string, rows: string) => `
    <h2 style="font-size:15px;margin:24px 0 4px;">${title}</h2>
    <table style="width:100%;border-collapse:collapse;">${rows}
    </table>`;

  const html = `
  <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;color:#3A3A3A;">
    <h1 style="font-size:20px;margin:0;">Time to order</h1>
    ${products.length ? table("Products", products.map((p) => row(p.name, productLine(p), p.order > 0 ? `Order ${n0(p.order)}` : "", p.isNew)).join("")) : ""}
    ${supplies.length ? table("Supplies", supplies.map((s) => row(s.name, supplyLine(s), "", s.isNew)).join("")) : ""}
    <p style="margin-top:24px;font-size:13px;color:#666;">Product numbers come from the last count less Square sales, so check the shelf before a big order. When you order, <a href="${siteUrl}/admin/inventory" style="color:#884A20;">mark it on the inventory page</a> and it stops showing up here.</p>
  </div>`;
  const text = [
    "Time to order",
    ...(products.length ? ["", "Products", ...products.map((p) => `- ${p.name}: ${productLine(p)}${p.order > 0 ? `. Order ${n0(p.order)}` : ""}${p.isNew ? " (new)" : ""}`)] : []),
    ...(supplies.length ? ["", "Supplies", ...supplies.map((s) => `- ${s.name}: ${supplyLine(s)}${s.isNew ? " (new)" : ""}`)] : []),
    "", `${siteUrl}/admin/inventory`,
  ].join("\n");
  return { subject: `Time to order: ${list([...new Set(fresh)])}`, html, text };
}
