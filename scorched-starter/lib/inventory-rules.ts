// lib/inventory-rules.ts
//
// The stock math, pure and import-free so it is unit-testable and the page can
// reuse it. What is left of an item is its last physical count, plus
// deliveries since, less what Square has sold since. Dates are Denver
// "YYYY-MM-DD" days; Square sales are known per day, not per minute. Each
// location is counted on its own; ordering looks at all of them together.

export const DEFAULT_LEAD_DAYS = 60; // until an item has a delivery of its own
export const SOON_DAYS = 30; // "order soon" starts this far ahead of the order point
export const STALE_COUNT_DAYS = 90;
export const COVER_MONTHS = [2, 3, 4, 6] as const;
export const DEFAULT_COVER_MONTHS = 3;
const DAYS_PER_MONTH = 30;

export type DaySales = { date: string; qty: number };
export type StockStatus = "count" | "order" | "soon" | "ok" | "idle";

export function addDaysYmd(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function daysBetweenYmd(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/**
 * The first day whose sales come off a count. A count made before noon is
 * taken before that day's sales, a later one after them.
 */
export function salesCountFrom(countDay: string, countHour: number): string {
  return countHour < 12 ? countDay : addDaysYmd(countDay, 1);
}

export function soldFrom(sales: DaySales[], from: string): number {
  return sales.reduce((s, d) => (d.date >= from ? s + d.qty : s), 0);
}

/**
 * Units a day: the faster of the last 28 and last 90 days, so a busy month
 * raises the order point right away and one slow month does not lower it.
 * `through` is the last day sales are known for.
 */
export function dailyRate(sales: DaySales[], through: string): number {
  const over = (n: number) => soldFrom(sales.filter((d) => d.date <= through), addDaysYmd(through, 1 - n)) / n;
  return Math.max(over(28), over(90), 0);
}

export function averageLeadDays(orders: { order_date: string; arrival_date: string | null }[]): number | null {
  const days = orders.flatMap((o) => (o.arrival_date ? [daysBetweenYmd(o.order_date, o.arrival_date)] : []));
  return days.length ? days.reduce((a, b) => a + b, 0) / days.length : null;
}

/** Stock at which a new order has to go in to arrive before running out. */
export const orderPoint = (rate: number, leadDays: number, safety: number) => Math.ceil(rate * leadDays) + safety;

export type PlaceStock = { onHand: number | null; rate: number };

/** Never counted but selling, or sold past its count: wrong, not just low. */
export const needsCount = (p: PlaceStock) => (p.onHand == null ? p.rate > 0 : p.onHand < 0);

/** All locations together. A place that is not counted, or is below zero, adds nothing. */
export function totalStock(places: PlaceStock[]): PlaceStock & { needsCount: boolean } {
  const counted = places.flatMap((p) => (p.onHand == null ? [] : [Math.max(0, p.onHand)]));
  return {
    onHand: counted.length ? counted.reduce((a, b) => a + b, 0) : null,
    rate: places.reduce((s, p) => s + p.rate, 0),
    needsCount: places.some(needsCount),
  };
}

export function stockStatus(i: { onHand: number | null; needsCount: boolean; incoming: number; rate: number; leadDays: number; safety: number }): StockStatus {
  if (i.needsCount) return "count";
  if (i.onHand == null) return "idle";
  if (i.rate === 0) return i.onHand + i.incoming <= i.safety ? "order" : "ok";
  const point = orderPoint(i.rate, i.leadDays, i.safety);
  const have = i.onHand + i.incoming;
  if (have <= point) return "order";
  return have <= point + i.rate * SOON_DAYS ? "soon" : "ok";
}

/**
 * How many to order now: enough to sell through the delivery wait and then
 * `coverMonths` more, on top of the safety stock, less what is here or on its
 * way. Rounded up to a multiple of 5.
 */
export function suggestedOrder(i: { onHand: number | null; incoming: number; rate: number; leadDays: number; safety: number }, coverMonths: number): number {
  const want = i.rate * (i.leadDays + coverMonths * DAYS_PER_MONTH) + i.safety - Math.max(0, i.onHand ?? 0) - i.incoming;
  return want <= 0 ? 0 : Math.ceil(want / 5) * 5;
}

export const daysLeft = (onHand: number | null, rate: number): number | null =>
  onHand == null || rate <= 0 ? null : Math.max(0, Math.floor(onHand / rate));
