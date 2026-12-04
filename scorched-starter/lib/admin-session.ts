// lib/admin-session.ts — server-only
//
// Replaces the old scheme where /api/admin/verify handed back the plaintext
// ADMIN_PASSWORD as the "token" and every route re-compared it to the same
// env var. A signed session carries {role, location} so the same token can
// express "full admin" vs. "this one location's staff," and every route
// checks it through requireAdmin()/requireInStudio() instead of a
// copy-pasted string comparison.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";

// "marketing" is the social media manager's login: bookings (read), events,
// courses, marketing campaigns and the marketing report, nothing else. It is
// denied by requireInStudio and requireAdmin, so a route has to opt it in
// through requireAdminOrMarketing.
export type Role = "admin" | "location" | "marketing";
export type LocationKey = "orem" | "slc";

export type Session = {
  role: Role;
  location: LocationKey | null; // null for admin (all locations); set for location-tier
  // A location's manager signs in with their own password and gets a normal
  // location-tier session plus this flag. Kept as a flag rather than a third
  // role so every existing `role === "location"` scoping check still applies.
  manager?: boolean;
};

// pv: a fingerprint of the password a marketing session signed in with, so
// changing MARKETING_PASSWORD signs her out everywhere.
type Payload = Session & { exp: number; pv?: string };

// No refresh flow exists, and the token this replaces never expired at all —
// long-lived matches existing behavior rather than introducing surprise logouts.
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 180;

function secret(): string {
  const s = process.env.ADMIN_SESSION_SECRET;
  if (!s) throw new Error("Missing ADMIN_SESSION_SECRET");
  return s;
}

// A manager login can create discount codes, so it expires after a shift
// rather than living for months on a shared counter device.
export const MANAGER_SESSION_TTL_MS = 1000 * 60 * 60 * 12;

// Shorter than the admin session: a contractor's login on her own devices.
export const MARKETING_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function marketingPasswordVersion(): string | null {
  const pw = process.env.MARKETING_PASSWORD;
  if (!pw) return null;
  return createHmac("sha256", secret()).update("marketing-pw:" + pw).digest("base64url").slice(0, 16);
}

export function signSession(session: Session, ttlMs: number = SESSION_TTL_MS): string {
  const payload: Payload = { ...session, exp: Date.now() + ttlMs };
  if (session.role === "marketing") payload.pv = marketingPasswordVersion() ?? undefined;
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): Session | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;

  const expectedSig = createHmac("sha256", secret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) return null;

  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
  if (payload.role !== "admin" && payload.role !== "location" && payload.role !== "marketing") return null;
  if (payload.role === "marketing") {
    const pv = marketingPasswordVersion();
    if (!pv || payload.pv !== pv) return null;
    return { role: "marketing", location: null, manager: false };
  }

  return {
    role: payload.role,
    location: payload.location ?? null,
    manager: payload.role === "location" && payload.manager === true,
  };
}

function tokenFromRequest(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  return auth.slice(7);
}

export function getSession(req: NextRequest): Session | null {
  const token = tokenFromRequest(req);
  if (!token) return null;
  return verifySessionToken(token);
}

// Most of the app: only the admin tier may call these routes.
export function requireAdmin(req: NextRequest): Session | null {
  const session = getSession(req);
  if (!session || session.role !== "admin") return null;
  return session;
}

// Staff codes: the full admin, or a location's manager (scoped to that
// location by the caller through session.location).
export function requireManager(req: NextRequest): Session | null {
  const session = getSession(req);
  if (!session) return null;
  if (session.role === "admin") return session;
  return session.manager && session.location ? session : null;
}

// The 4 In Studio routes (bookings, waivers, print-jobs, equipment-reports):
// either tier may call, but callers must use session.location to scope reads
// and writes — null means admin (all locations), a location key means that
// location only. This function itself does no scoping; it just authenticates.
export function requireInStudio(req: NextRequest): Session | null {
  const session = getSession(req);
  if (!session || session.role === "marketing") return null;
  return session;
}

// Routes the social media manager may use, alongside the full admin.
export function requireAdminOrMarketing(req: NextRequest): Session | null {
  const session = getSession(req);
  if (!session || (session.role !== "admin" && session.role !== "marketing")) return null;
  return session;
}

// True if this session may act on a row belonging to `recordLocation` — admin
// (location === null) always can; a location-tier session only for its own.
export function canAccessLocation(session: Session, recordLocation: string): boolean {
  return session.role === "admin" || session.location === recordLocation;
}

// scrypt password hashing for location passwords, which — unlike
// ADMIN_PASSWORD — are DB-resident and admin-editable via /admin/locations,
// so they get hashed rather than compared as plaintext.
export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const candidate = scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, "hex");
  if (candidate.length !== stored.length) return false;
  return timingSafeEqual(candidate, stored);
}
