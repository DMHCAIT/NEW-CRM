import { NextResponse } from "next/server";
import { HttpError, jsonError, readJson, requireUser } from "@/lib/server/auth";
import { fetchDealWorkspace } from "@/lib/server/deal-workspace";
import { DEAL_OWNER_FIELD } from "@/lib/deals";
import { dbError, uuid } from "@/lib/live-leads";
import { checkOrigin } from "@/lib/server/login";

export async function GET(request: Request) {
  const started = Date.now();
  try {
    const { supabase, user } = await requireUser();
    const authenticated = Date.now();
    const data = await fetchDealWorkspace(supabase, user, new URL(request.url).searchParams);
    return NextResponse.json(data, { headers: {
      "Cache-Control": "private, no-store",
      "Server-Timing": `auth;dur=${authenticated - started}, data;dur=${Date.now() - authenticated}`,
    } });
  } catch (error) { return jsonError(error); }
}

export async function PATCH(request: Request) {
  try {
    checkOrigin(request);
    const { supabase, user } = await requireUser("leads.edit");
    if (user.profile.role !== "super_admin" || !user.permissions.includes("leads.assign")) {
      throw new HttpError(403, "Only a Super Admin with assignment permission can change deal owners.");
    }
    const body = await readJson<{ leadId?: unknown; ownerId?: unknown }>(request);
    if (typeof body.leadId !== "string" || typeof body.ownerId !== "string") {
      throw new HttpError(400, "Choose a deal and lead owner.");
    }
    const leadId = uuid(body.leadId);
    const ownerId = uuid(body.ownerId);
    const [{ data: lead, error: leadError }, { data: owner, error: ownerError }] = await Promise.all([
      supabase.from("leads").select("id,custom_fields,stage:lead_stages(name)")
        .eq("id", leadId).eq("is_archived", false).is("merged_into_id", null).maybeSingle(),
      supabase.from("profiles").select("id").eq("id", ownerId)
        .eq("status", "active").is("deleted_at", null).maybeSingle(),
    ]);
    dbError(leadError);
    dbError(ownerError);
    const stage = Array.isArray(lead?.stage) ? lead.stage[0] : lead?.stage;
    if (!lead || !["closed won", "already enrolled"].includes(stage?.name?.toLowerCase() ?? "")) {
      throw new HttpError(404, "Deal not found.");
    }
    if (!owner) throw new HttpError(400, "Choose an active lead owner.");
    const customFields = lead.custom_fields && typeof lead.custom_fields === "object"
      ? lead.custom_fields as Record<string, unknown> : {};
    const { data: saved, error: saveError } = await supabase.from("leads")
      .update({ custom_fields: { ...customFields, [DEAL_OWNER_FIELD]: ownerId }, modified_by: user.id })
      .eq("id", leadId).eq("is_archived", false).select("id").maybeSingle();
    dbError(saveError);
    if (!saved) throw new HttpError(403, "Lead owner could not be saved.");
    return NextResponse.json({ id: leadId, dealOwnerId: ownerId }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
