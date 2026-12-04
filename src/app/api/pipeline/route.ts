import { NextResponse } from "next/server";
import { z } from "zod";
import { pipelineAnalyticsSchema } from "@/lib/server/pipeline-analytics";
import { dbError } from "@/lib/live-leads";
import { HttpError, jsonError, requireUser } from "@/lib/server/auth";

const querySchema = z.object({
  start: z.union([z.iso.date(), z.literal("")]), end: z.union([z.iso.date(), z.literal("")]),
  manager: z.union([z.guid(), z.literal("")]), team: z.union([z.guid(), z.literal("")]),
  counselor: z.union([z.guid(), z.literal("")]), search: z.string().max(200),
  offset: z.coerce.number().int().min(0).max(2147483600),
}).refine(value => (value.start === "" && value.end === "") || (value.start !== "" && value.end !== "" && value.start <= value.end));

export async function GET(request: Request) {
  try {
    const { supabase, user } = await requireUser("pipeline.view");
    if (!user.permissions.includes("leads.view")) throw new HttpError(403, "Lead access is required.");
    if (user.profile.role === "accounts") throw new HttpError(403, "Pipeline analytics are not available for Accounts.");
    const params = new URL(request.url).searchParams;
    const parsed = querySchema.safeParse({
      start: params.get("start"), end: params.get("end"), manager: params.get("manager") ?? "",
      team: params.get("team") ?? "", counselor: params.get("counselor") ?? "",
      search: params.get("search") ?? "", offset: params.get("offset") ?? 0,
    });
    if (!parsed.success) throw new HttpError(400, "Choose valid pipeline filters and dates.");
    const value = parsed.data;
    const { data, error } = await supabase.rpc("crm_pipeline_analytics", {
      p_start: value.start || null, p_end: value.end || null, p_manager: value.manager || null,
      p_team: value.team || null, p_counselor: value.counselor || null,
      p_search: value.search, p_offset: value.offset,
    });
    dbError(error);
    const result = pipelineAnalyticsSchema.safeParse(data);
    if (!result.success) throw new HttpError(500, "Invalid pipeline analytics response.");
    return NextResponse.json({ ...result.data, role: user.profile.role }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error); }
}
