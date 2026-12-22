import "server-only";
export function isDocumentStaging(){
 return process.env.VERCEL_ENV==="preview" && process.env.EC_STUDIO_OS_STAGING==="true" && process.env.NEXT_PUBLIC_SUPABASE_URL==="https://rpvjxvwvoqjugjfjesfq.supabase.co";
}
