"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { vulfMono } from "@/app/fonts";
import { getAdminToken } from "@/lib/adminAuth";
import { useAdminSession } from "@/lib/adminSession";
import LocationFilter from "@/components/admin/LocationFilter";
import { CheckCheck, Download, Inbox, Printer, RotateCcw, Settings2 } from "lucide-react";
import type { PrintJobRecord } from "@/lib/supabase";

type JobWithProduct = PrintJobRecord & {
  products: { name: string; width_in: number; height_in: number } | null;
};

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function slugify(name: string) {
  return name.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

function fmtDateForFilename(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function downloadAsPng(dataUrl: string, filename: string) {
  const img = new Image();
  img.src = dataUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = reject;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = filename;
  a.click();
}

// Rules for the print sheet. On screen the sheet is hidden. While one is on the
// page, printing shows only the sheet: the design at its real size in inches,
// centered on a letter page, with the product name under it.
const PRINT_CSS = `
#print-sheet { display: none; }
@media print {
  @page { size: letter portrait; margin: 0; }
  html:has(#print-sheet), html:has(#print-sheet) body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  body:has(> #print-sheet) > *:not(#print-sheet) { display: none !important; }
  #print-sheet { display: flex; flex-direction: column; align-items: center; padding-top: 0.25in; }
  #print-sheet img { display: block; object-fit: contain; border: 0.5pt solid #ddd; }
  #print-sheet p { margin-top: 6pt; font: 8pt 'Courier New', Courier, monospace; color: #555; letter-spacing: 0.04em; }
}
`;

// Prints one job from this page, with no new tab and no download, so a phone
// goes straight from the PRINT tap to its own print sheet. Resolves once the
// print sheet closes (true), or never if the browser does not report that.
// The sheet stays in the page afterwards because some phones report "closed"
// while their print preview is still reading it; the next print replaces it.
function printJob(job: JobWithProduct, onNotOpened?: () => void): Promise<boolean> {
  const name = job.products?.name ?? "Product";
  const w = job.products?.width_in ?? 4;
  const h = job.products?.height_in ?? 4;

  document.getElementById("print-sheet")?.remove();
  const sheet = document.createElement("div");
  sheet.id = "print-sheet";
  const img = document.createElement("img");
  img.src = job.image_base64;
  img.alt = name;
  img.style.width = `${w}in`;
  img.style.height = `${h}in`;
  const label = document.createElement("p");
  label.textContent = `${name}, ${w} x ${h} in`;
  sheet.append(img, label);
  document.body.appendChild(sheet);

  // No waiting before print(): iPhone and iPad Safari ignore print() unless it
  // runs in the same tap, and any await loses that. The image is already on
  // screen as the thumbnail, so it is decoded in time for the print preview.
  //
  // Some setups ignore print() without any error (an iPad running the site
  // from a home-screen icon, or a page still on older code). If the print
  // sheet has not opened 2 seconds after the tap, onNotOpened runs so the page
  // can say so instead of doing nothing.
  return new Promise<boolean>((resolve) => {
    let opened = false;
    const markOpened = () => { opened = true; };
    window.addEventListener("beforeprint", markOpened, { once: true });
    window.addEventListener("afterprint", () => {
      opened = true;
      window.removeEventListener("beforeprint", markOpened);
      resolve(true);
    }, { once: true });
    window.print();
    setTimeout(() => { if (!opened) onNotOpened?.(); }, 2000);
  });
}

// True when the site runs from a home-screen icon instead of in Safari.
function isHomeScreenApp(): boolean {
  if (typeof window === "undefined") return false;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
    || window.matchMedia("(display-mode: standalone)").matches;
}

export default function PrintQueuePage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const saved = getAdminToken();
    if (!saved) { router.replace("/admin"); return; }
    setToken(saved);
  }, [router]);

  if (!token) return null;
  return <PrintQueueDashboard token={token} />;
}

function PrintQueueDashboard({ token }: { token: string }) {
  const { role } = useAdminSession();
  const [jobs, setJobs] = useState<JobWithProduct[]>([]);
  const [recentlyPrinted, setRecentlyPrinted] = useState<JobWithProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [locationFilter, setLocationFilter] = useState<"" | "orem" | "slc">("");
  // The job PRINT just moved to Recently Printed, so one tap can bring it back.
  const [justPrinted, setJustPrinted] = useState<{ id: string; name: string } | null>(null);
  // PRINT was tapped but this device never opened its print sheet.
  const [printDidNotOpen, setPrintDidNotOpen] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const query = locationFilter ? `?location=${locationFilter}` : "";
    fetch(`/api/admin/print-jobs${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then(({ jobs: list, recentlyPrinted: printed, error: err }) => {
        if (err) throw new Error(err);
        setJobs(list ?? []);
        setRecentlyPrinted(printed ?? []);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, locationFilter]);

  useEffect(() => { load(); }, [load]);

  async function markPrinted(id: string) {
    setMarking(id);
    try {
      const res = await fetch(`/api/admin/print-jobs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("Failed to update");
      const job = jobs.find((j) => j.id === id);
      if (job) {
        setJobs((prev) => prev.filter((j) => j.id !== id));
        setRecentlyPrinted((prev) => [{ ...job, status: "printed" as const }, ...prev]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setMarking(null);
    }
  }

  // PRINT: open the print sheet, then move the job to Recently Printed when it
  // closes. The browser cannot say whether the sheet was cancelled, so the
  // notice offers Undo.
  async function printAndMark(job: JobWithProduct) {
    setJustPrinted(null);
    setPrintDidNotOpen(false);
    await printJob(job, () => setPrintDidNotOpen(true));
    setPrintDidNotOpen(false);
    await markPrinted(job.id);
    setJustPrinted({ id: job.id, name: job.products?.name ?? "Design" });
  }

  async function restoreJob(id: string) {
    setRestoring(id);
    try {
      const res = await fetch(`/api/admin/print-jobs/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ restore: true }),
      });
      if (!res.ok) throw new Error("Failed to restore");
      const job = recentlyPrinted.find((j) => j.id === id);
      if (job) {
        setRecentlyPrinted((prev) => prev.filter((j) => j.id !== id));
        setJobs((prev) => [...prev, { ...job, status: "pending" as const }].sort((a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        ));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setRestoring(null);
    }
  }

  return (
    <section className="container-px py-12 sm:py-16 max-w-4xl mx-auto">
      <div className="flex items-end justify-between mb-8">
        <div>
          <h1 className="h2 font-bold">Print Queue</h1>
        </div>
        <div className="flex items-center gap-3">
          {role === "admin" && (
            <LocationFilter
              className={`${vulfMono.className} rounded-lg border border-black/15 px-3 py-1.5 text-xs bg-white`}
              value={locationFilter}
              onChange={setLocationFilter}
            />
          )}
          <Link
            href="/admin/products"
            className={`${vulfMono.className} flex items-center gap-1.5 text-xs text-neutral-500 border border-black/15 rounded-lg px-3 py-1.5 hover:bg-neutral-50 transition-colors`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Edit Dimensions
          </Link>
          <button
            onClick={load}
            className={`${vulfMono.className} text-xs text-neutral-400 underline underline-offset-2 hover:text-neutral-700`}
          >
            Refresh
          </button>
        </div>
      </div>

      <style>{PRINT_CSS}</style>

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3 mb-6">{error}</p>
      )}

      {printDidNotOpen && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 text-sm text-neutral-800 bg-amber-50 border border-amber-300 rounded-lg px-4 py-3 mb-6"
        >
          {isHomeScreenApp() ? (
            <span>
              The print window can&apos;t open from the home-screen app. Open this page in Safari,
              sign in, and tap PRINT there.
            </span>
          ) : (
            <span>
              The print window didn&apos;t open. Reload the page and tap PRINT again. If it still
              doesn&apos;t open, tap DOWNLOAD and print the picture from Photos or Files.
            </span>
          )}
          <div className="flex flex-shrink-0 gap-2">
            {isHomeScreenApp() ? (
              <a
                href={typeof window !== "undefined" ? window.location.href : "/admin/print-queue"}
                target="_blank"
                rel="noopener"
                className={`${vulfMono.className} rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs tracking-[0.12em] font-semibold text-neutral-700 hover:bg-neutral-50`}
              >
                OPEN IN SAFARI
              </a>
            ) : (
              <button
                onClick={() => window.location.reload()}
                className={`${vulfMono.className} rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs tracking-[0.12em] font-semibold text-neutral-700 hover:bg-neutral-50`}
              >
                RELOAD
              </button>
            )}
          </div>
        </div>
      )}

      {justPrinted && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 text-sm text-neutral-800 bg-[#519A70]/10 border border-[#519A70]/30 rounded-lg px-4 py-3 mb-6"
        >
          <span>{justPrinted.name} moved to Recently Printed.</span>
          <button
            onClick={() => { restoreJob(justPrinted.id); setJustPrinted(null); }}
            className={`${vulfMono.className} flex-shrink-0 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs tracking-[0.12em] font-semibold text-neutral-700 hover:bg-neutral-50`}
          >
            DIDN&apos;T PRINT? UNDO
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-neutral-400 py-16 justify-center">
          <span className="inline-block w-4 h-4 border-2 border-neutral-300 border-t-neutral-600 rounded-full animate-spin" />
          Loading queue…
        </div>
      ) : jobs.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-24 text-neutral-400">
          <Inbox className="w-10 h-10" />
          <p className={`${vulfMono.className} text-sm`}>Queue is empty</p>
        </div>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => {
            const productSlug = slugify(job.products?.name ?? "product");
            const dateSlug = fmtDateForFilename(job.created_at);
            const filename = `scorched-print-${productSlug}-${dateSlug}.png`;

            return (
              <div
                key={job.id}
                className="rounded-2xl border border-black/10 bg-white p-4 sm:p-5 shadow-sm"
              >
                {/* Top row: thumbnail + info */}
                <div className="flex gap-4 items-start">
                  <div className="flex-shrink-0 w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border border-black/10 bg-neutral-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={job.image_base64}
                      alt="Design thumbnail"
                      className="w-full h-full object-contain"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className={`${vulfMono.className} font-bold text-sm`}>
                      {job.products?.name ?? "Unknown product"}
                    </p>
                    {job.products && (
                      <p className={`${vulfMono.className} text-xs text-neutral-500 mt-0.5`}>
                        {job.products.width_in}&Prime;W × {job.products.height_in}&Prime;H
                      </p>
                    )}
                    <p className={`${vulfMono.className} text-xs text-neutral-400 mt-2`}>
                      Submitted {fmtDateTime(job.created_at)}
                    </p>
                  </div>

                  {/* Buttons: column on sm+, hidden here on mobile */}
                  <div className="hidden sm:flex flex-col gap-2 flex-shrink-0">
                    <button
                      onClick={() => printAndMark(job)}
                      aria-label="Print"
                      className={`${vulfMono.className} flex items-center gap-1.5 rounded-xl bg-[#884A20] px-4 py-2.5 text-xs tracking-[0.15em] text-white font-semibold hover:opacity-90`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      PRINT
                    </button>
                    <button
                      onClick={() => downloadAsPng(job.image_base64, filename)}
                      aria-label="Download as PNG"
                      className={`${vulfMono.className} flex items-center gap-1.5 rounded-xl border border-black/15 bg-white px-4 py-2.5 text-xs tracking-[0.15em] text-neutral-700 font-semibold hover:bg-neutral-50`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      DOWNLOAD
                    </button>
                    <button
                      onClick={() => markPrinted(job.id)}
                      disabled={marking === job.id}
                      aria-label="Mark as printed"
                      className={`${vulfMono.className} flex items-center gap-1.5 rounded-xl bg-[#519A70] px-4 py-2.5 text-xs tracking-[0.15em] text-white font-semibold hover:opacity-90 disabled:opacity-60`}
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      {marking === job.id ? "SAVING…" : "MARK PRINTED"}
                    </button>
                  </div>
                </div>

                {/* Buttons: icon row on mobile only */}
                <div className="sm:hidden flex gap-2 mt-3 pt-3 border-t border-black/5">
                  <button
                    onClick={() => printAndMark(job)}
                    aria-label="Print"
                    className={`${vulfMono.className} flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#884A20] py-2.5 text-xs tracking-[0.12em] text-white font-semibold hover:opacity-90`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    PRINT
                  </button>
                  <button
                    onClick={() => downloadAsPng(job.image_base64, filename)}
                    aria-label="Download as PNG"
                    className={`${vulfMono.className} flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-black/15 bg-white py-2.5 text-xs tracking-[0.12em] text-neutral-700 font-semibold hover:bg-neutral-50`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    SAVE
                  </button>
                  <button
                    onClick={() => markPrinted(job.id)}
                    disabled={marking === job.id}
                    aria-label="Mark as printed"
                    className={`${vulfMono.className} flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#519A70] py-2.5 text-xs tracking-[0.12em] text-white font-semibold hover:opacity-90 disabled:opacity-60`}
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    DONE
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recently Printed */}
      {recentlyPrinted.length > 0 && (
        <div className="mt-12">
          <h2 className={`${vulfMono.className} text-xs tracking-widest uppercase text-neutral-400 mb-4`}>
            Recently Printed
          </h2>
          <div className="space-y-3">
            {recentlyPrinted.map((job) => {
              const productSlug = slugify(job.products?.name ?? "product");
              const dateSlug = fmtDateForFilename(job.created_at);
              const filename = `scorched-print-${productSlug}-${dateSlug}.png`;
              return (
                <div
                  key={job.id}
                  className="rounded-2xl border border-black/10 bg-neutral-50 p-4 sm:p-5 opacity-70"
                >
                  <div className="flex gap-4 items-center">
                    <div className="flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden border border-black/10 bg-neutral-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={job.image_base64}
                        alt="Design thumbnail"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`${vulfMono.className} font-bold text-sm`}>
                        {job.products?.name ?? "Unknown product"}
                      </p>
                      <p className={`${vulfMono.className} text-xs text-neutral-400 mt-0.5`}>
                        Printed {fmtDateTime(job.printed_at ?? job.created_at)}
                      </p>
                    </div>
                    <div className="flex gap-2 flex-shrink-0">
                      <button
                        onClick={() => downloadAsPng(job.image_base64, filename)}
                        aria-label="Download as PNG"
                        className={`${vulfMono.className} hidden sm:flex items-center gap-1.5 rounded-xl border border-black/15 bg-white px-3 py-2 text-xs tracking-[0.12em] text-neutral-600 font-semibold hover:bg-neutral-50`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        DOWNLOAD
                      </button>
                      <button
                        onClick={() => restoreJob(job.id)}
                        disabled={restoring === job.id}
                        aria-label="Move back to queue"
                        className={`${vulfMono.className} flex items-center gap-1.5 rounded-xl border border-black/15 bg-white px-3 py-2 text-xs tracking-[0.12em] text-neutral-600 font-semibold hover:bg-neutral-50 disabled:opacity-60`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{restoring === job.id ? "RESTORING…" : "RESTORE"}</span>
                        <span className="sm:hidden">{restoring === job.id ? "…" : "UNDO"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <p className={`${vulfMono.className} text-xs text-neutral-300 text-center mt-12`}>
        Printed jobs are automatically removed after 24 hours.
      </p>
    </section>
  );
}
