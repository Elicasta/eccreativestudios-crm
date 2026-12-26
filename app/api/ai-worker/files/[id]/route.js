import { NextResponse } from "next/server";

import { jsonError, noStoreHeaders, routeError } from "@/lib/api";
import { requireAiWorker } from "@/lib/ai/worker-auth";
import { signedFileUrl } from "@/lib/session-prep";

export async function GET(request, { params }) {
  try {
    const { admin, organizationId } = await requireAiWorker(request);
    const { id } = await params;
    const { data: file } = await admin
      .from("files")
      .select("id, organization_id, upload_status")
      .eq("id", id)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!file || file.upload_status !== "ready")
      return jsonError("File not found.", 404, "not_found", noStoreHeaders());
    const url = await signedFileUrl(file.id, 120);
    if (!url) return jsonError("File not found.", 404, "not_found", noStoreHeaders());
    return NextResponse.redirect(url, {
      status: 302,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    return routeError(error);
  }
}
