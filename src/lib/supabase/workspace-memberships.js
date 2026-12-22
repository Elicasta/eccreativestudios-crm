import "server-only";
// Separate RLS-scoped reads avoid ambiguous PostgREST organization embeds.
export async function loadWorkspaceMemberships(supabase,userId,roles){
 let query=supabase.from("organization_members").select("organization_id,role").eq("user_id",userId).eq("status","active").order("created_at");
 if(roles?.length)query=query.in("role",roles);
 const {data:members,error}=await query;
 if(error)throw Error("Unable to load memberships");
 if(!members?.length)return [];
 const {data:orgs,error:orgError}=await supabase.from("organizations").select("id,name,slug,currency,timezone,sender_name,sender_email").in("id",members.map(m=>m.organization_id)).is("deleted_at",null);
 if(orgError)throw Error("Unable to load organizations");
 const byId=new Map((orgs||[]).map(o=>[o.id,o]));
 return members.filter(m=>byId.has(m.organization_id)).map(m=>({...m,organizations:byId.get(m.organization_id)}));
}
