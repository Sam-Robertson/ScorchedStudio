// app/admin/schedule/page.tsx
// The schedule now lives on the bookings calendar (admin role sees who is
// working each day). Kept as a redirect so old links still work.
import { redirect } from "next/navigation";

export default function AdminSchedulePage() {
  redirect("/admin/bookings");
}
