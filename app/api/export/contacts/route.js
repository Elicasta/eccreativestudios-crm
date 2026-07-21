import { routeError } from "@/lib/api";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

function csv(value) {
  const result = value == null ? "" : String(value);
  return /[",\n\r]/.test(result) ? `"${result.replaceAll('"', '""')}"` : result;
}

export async function GET(request) {
  try {
    const organizationId = request.nextUrl.searchParams.get("organizationId");
    const { supabase } = await requireOrganizationMembership(organizationId, [
      "owner",
      "admin",
      "manager",
      "staff",
    ]);
    const { data, error } = await supabase
      .from("contacts")
      .select(
        "first_name,last_name,email,phone,kind,lifetime_value,last_contact_at,next_follow_up_at,created_at",
      )
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .order("created_at");
    if (error) throw error;
    const header = [
      "First name",
      "Last name",
      "Email",
      "Phone",
      "Status",
      "Lifetime value",
      "Last contact",
      "Next follow-up",
      "Created",
    ];
    const rows = (data || []).map((item) => [
      item.first_name,
      item.last_name,
      item.email,
      item.phone,
      item.kind,
      item.lifetime_value,
      item.last_contact_at,
      item.next_follow_up_at,
      item.created_at,
    ]);
    const body = [header, ...rows]
      .map((row) => row.map(csv).join(","))
      .join("\r\n");
    return new Response(`\uFEFF${body}`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="contacts-${new Date().toISOString().slice(0, 10)}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return routeError(error);
  }
}
