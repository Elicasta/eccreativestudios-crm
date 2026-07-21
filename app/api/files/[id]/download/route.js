import { NextResponse } from "next/server";

import { jsonError, routeError } from "@/lib/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/auth";

export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const { supabase } = await requireUser();
    const { data: file, error } = await supabase
      .from("files")
      .select("id, bucket, object_path, original_name, upload_status")
      .eq("id", id)
      .is("deleted_at", null)
      .single();
    if (error || !file || file.upload_status !== "ready")
      return jsonError("File not found.", 404, "not_found");
    const admin = createSupabaseAdminClient();
    const { data: signed, error: signError } = await admin.storage
      .from(file.bucket)
      .createSignedUrl(file.object_path, 60, { download: file.original_name });
    if (signError || !signed?.signedUrl)
      throw signError || new Error("Could not create download link.");
    return NextResponse.redirect(signed.signedUrl, {
      status: 302,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return routeError(error);
  }
}
