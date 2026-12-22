import ClientOnlyApp from "../ClientOnlyApp";
import { notFound } from "next/navigation";

export async function generateMetadata({ searchParams }) {
  const {workspace} = (await searchParams) || {};
  return {title: `Local prototype · ${workspace === "story" ? "The Story Room" : workspace === "all" ? "All Businesses" : "EC Creative Studios"}`};
}

export default function DemoPage() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DEMO !== "true" && process.env.VERCEL_ENV !== "preview"
  )
    notFound();
  return <ClientOnlyApp showDocumentPreview={process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview"} />;
}
