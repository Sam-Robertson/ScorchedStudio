"use client";

// Reporting, on the site again. From 2026-10-12 to 2026-12-04 the reports lived
// in a published Claude artifact fed by a daily data snapshot. The same
// dashboard (public/admin-reports/) is now served by the app and shown here
// in "site mode": it signs in with this admin session and reads the live API,
// so there is no snapshot and nothing is shared by public link. It runs in an
// iframe so its stylesheet stays separate from the admin's Tailwind.
//
// Deep links keep working: /admin/reporting#costs opens the Costs tab, and the
// address bar follows the tab as you move around.

import { useEffect, useRef, useState } from "react";

const SRC = "/admin-reports/reports.html";

export default function AdminReportingPage() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    setSrc(SRC + (window.location.hash || ""));
  }, []);

  // Mirror the dashboard's tab into this page's address bar.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !src) return;
    let inner: Window | null = null;
    const sync = () => {
      const hash = inner?.location.hash ?? "";
      if (hash !== window.location.hash) history.replaceState(null, "", window.location.pathname + hash);
    };
    const onLoad = () => {
      inner = frame.contentWindow;
      inner?.addEventListener("hashchange", sync);
      sync();
    };
    // A hash typed into this page's address bar (or a link to #costs) moves the dashboard.
    const push = () => {
      if (inner && inner.location.hash !== window.location.hash) inner.location.hash = window.location.hash;
    };
    frame.addEventListener("load", onLoad);
    window.addEventListener("hashchange", push);
    const poll = window.setInterval(sync, 1000); // replaceState inside the frame fires no event
    return () => {
      frame.removeEventListener("load", onLoad);
      window.removeEventListener("hashchange", push);
      inner?.removeEventListener("hashchange", sync);
      window.clearInterval(poll);
    };
  }, [src]);

  if (!src) return null;
  return (
    <iframe
      ref={frameRef}
      src={src}
      title="Reports"
      className="block w-full border-0 h-[calc(100dvh-3.5rem)] md:h-dvh"
    />
  );
}
