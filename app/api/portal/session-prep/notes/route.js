import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { loadPortalMembership } from "@/lib/session-prep";
import { requireUser } from "@/lib/supabase/auth";

export async function POST(request) {
  try {
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const body = await request.json().catch(() => ({}));
    const notes = {
      vibe: String(body.notes?.vibe || "").slice(0, 2000),
      wardrobe: String(body.notes?.wardrobe || "").slice(0, 2000),
      mustHave: String(body.notes?.mustHave || "").slice(0, 2000),
      kidsPets: String(body.notes?.kidsPets || "").slice(0, 2000),
      locations: String(body.notes?.locations || "").slice(0, 2000),
    };
    const { error } = await supabase.rpc("portal_save_session_prep_notes", {
      target_project_id: body.projectId,
      pinterest: String(body.pinterest || "").slice(0, 500),
      notes_value: notes,
    });
    if (error) return jsonError(error.message, 400, "save_failed");
    return jsonOk({ saved: true }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
