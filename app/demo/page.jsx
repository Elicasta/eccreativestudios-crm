import ClientOnlyApp from "../ClientOnlyApp";
import { notFound } from "next/navigation";

export const metadata = { title: "Local prototype · EC Creative Studios" };

export default function DemoPage() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DEMO !== "true" && process.env.VERCEL_ENV !== "preview"
  )
    notFound();
  return <ClientOnlyApp showDocumentPreview={process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview"} />;
}
