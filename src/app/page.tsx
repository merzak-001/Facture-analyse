import { getDashboardStats, listInvoices } from "@/lib/db";
import { hasServerApiKey } from "@/lib/gemini";
import { InvoiceWorkspace } from "@/components/InvoiceWorkspace";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialInvoices = listInvoices();
  const initialStats = getDashboardStats();
  const initialHasServerKey = hasServerApiKey();

  return (
    <InvoiceWorkspace
      initialInvoices={initialInvoices}
      initialStats={initialStats}
      initialHasServerKey={initialHasServerKey}
    />
  );
}
