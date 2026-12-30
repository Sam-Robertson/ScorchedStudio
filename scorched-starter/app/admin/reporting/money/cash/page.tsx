import { redirect } from "next/navigation";

// Cash is two cards on the Profit page now; this keeps old links working.
export default function CashPage() {
  redirect("/admin/reporting/money#cash");
}
