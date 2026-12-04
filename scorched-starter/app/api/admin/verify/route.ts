// app/api/admin/verify/route.ts
import { MANAGER_SESSION_TTL_MS, MARKETING_SESSION_TTL_MS, signSession } from "@/lib/admin-session";
import { matchLocationPassword, matchManagerPassword } from "@/lib/locations";

export async function POST(req: Request) {
  try {
    const { password } = await req.json();
    if (!password) {
      return Response.json({ error: "Invalid password" }, { status: 401 });
    }

    if (password === process.env.ADMIN_PASSWORD) {
      const token = signSession({ role: "admin", location: null });
      return Response.json({ token, role: "admin", location: null });
    }

    if (process.env.MARKETING_PASSWORD && password === process.env.MARKETING_PASSWORD) {
      const token = signSession({ role: "marketing", location: null }, MARKETING_SESSION_TTL_MS);
      return Response.json({ token, role: "marketing", location: null });
    }

    // Checked before the counter password; setting a manager password that
    // matches the counter password is refused, so the two never collide.
    const managed = await matchManagerPassword(password);
    if (managed) {
      const token = signSession({ role: "location", location: managed, manager: true }, MANAGER_SESSION_TTL_MS);
      return Response.json({ token, role: "location", location: managed, manager: true });
    }

    const location = await matchLocationPassword(password);
    if (location) {
      const token = signSession({ role: "location", location });
      return Response.json({ token, role: "location", location });
    }

    return Response.json({ error: "Invalid password" }, { status: 401 });
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
}
