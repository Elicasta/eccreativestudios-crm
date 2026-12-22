import { notFound } from "next/navigation";
import ClientDocumentsPreview from "@/features/client-documents/ClientDocumentsPreview";
export const metadata={title:"Client documents | Private design preview",robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.NODE_ENV==="production" && process.env.VERCEL_ENV!=="preview")notFound();
 return <ClientDocumentsPreview/>;
}
