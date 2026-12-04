import { NextResponse } from "next/server";
import { fetchProfiles, fetchStages } from "@/lib/crm-data";
import { HttpError, jsonError, readJson, requireUser } from "@/lib/server/auth";
import { dbError, enforceDuplicatePolicy, fetchLeadConfiguration, parseLead, validateCustomFields, validateNewLeadFields } from "@/lib/live-leads";
import { checkOrigin } from "@/lib/server/login";
import { fetchLeadPage, fetchLeadPages, queryParameters } from "@/lib/server/lead-query";
import { fetchLeadListData } from "@/lib/server/lead-list";
import { fetchLeadModifiers } from "@/lib/server/lead-modifiers";

export async function GET(request: Request) {
  const started = Date.now();
  try {
    const params = new URL(request.url).searchParams;
    const view = params.get("view");
    const { supabase, user } = await requireUser(view === "pipeline" ? "pipeline.view" : "leads.view");
    const authenticated = Date.now();
    const respond = (data: unknown) => NextResponse.json(data, { headers: {
      "Cache-Control": "private, no-store",
      "Server-Timing": `auth;dur=${authenticated - started}, data;dur=${Date.now() - authenticated}`,
    } });
    if (view === "modifiers") {
      const modifiers = await fetchLeadModifiers(supabase);
      return respond({ modifiers: modifiers.filter(modifier => modifier.active).map(modifier => modifier.full_name) });
    }
    const query = queryParameters(params);
    const requestedPageSize = params.has("pageSize") ? Number(params.get("pageSize")) : 50;
    if (![10, 20, 50, 100].includes(requestedPageSize)) throw new HttpError(400, "Choose a page size of 10, 20, 50 or 100.");
    if (view === "pipeline" && params.get("layout") === "table") {
      if (query.filter.criteria.length) throw new HttpError(400, "Custom criteria are not supported in the pipeline table.");
      const owners = [...new Set(params.getAll("owner"))];
      if (owners.some(owner => owner !== "__unassigned" && !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(owner))) {
        throw new HttpError(400, "Invalid pipeline owner.");
      }
      const tableQuery = { ...query, owner: owners.join(","), filter: { ...query.filter, matchMode: "all" as const, criteria: [
        { id: "pipeline-stages", field: "stage" as const, operator: "in" as const, value: "Hot\nProspect" },
      ] } };
      if (params.get("metadata") === "0" || query.countOnly) return respond(await fetchLeadPage(supabase, tableQuery, 25));
      const [stages, profiles, page] = await Promise.all([
        fetchStages(supabase), fetchProfiles(supabase), fetchLeadPage(supabase, tableQuery, 25),
      ]);
      return respond({ ...page, stages, profiles, user });
    }
    if (params.get("metadata") === "0" || query.countOnly) return respond(await fetchLeadPage(supabase, query, view === "pipeline" ? 25 : requestedPageSize));
    if (params.get("metadata") === "only") {
      const [stages, profiles, configuration] = await Promise.all([
        fetchStages(supabase), fetchProfiles(supabase), fetchLeadConfiguration(supabase),
      ]);
      return respond({
        leads: [], stages, profiles, modifiers: [], user,
        filters: [], columns: null, configuration,
        hasMore: false, nextCursor: null,
      });
    }
    if (view === "pipeline") {
      const stagesRequest = fetchStages(supabase);
      const [stages, profiles, stagePages] = await Promise.all([
        stagesRequest, fetchProfiles(supabase),
        stagesRequest.then(async stages => {
          const groups = [...stages.map(stage => stage.id), "__none"].filter(stage => !query.stage || stage === query.stage);
          const pages = await fetchLeadPages(supabase, groups.map(stage => ({ ...query, stage })), 25);
          return pages.map((page, index) => ({ stage: groups[index], ...page }));
        }),
      ]);
      return respond({ leads: stagePages.flatMap(group => group.leads), hasMore: false, nextCursor: null, stagePages, stages, profiles, user });
    }
    return respond(await fetchLeadListData(supabase, user, query, requestedPageSize, params.get("metadata") === "only"));
  } catch (error) { return jsonError(error); }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const { supabase, user } = await requireUser("leads.create");
    const { duplicateOverride, ...body } = await readJson<Record<string, unknown>>(request);
    const input = parseLead(body);
    const configuration = await fetchLeadConfiguration(supabase);
    validateNewLeadFields(input, configuration);
    const activeStages = await fetchStages(supabase);
    if (!activeStages.some((stage) => stage.id === input.stage_id)) throw new HttpError(400, "Choose an active stage.");
    validateCustomFields(input.custom_fields, configuration);
    if (input.assignee_id && input.assignee_id !== user.id && !user.permissions.includes("leads.assign")) throw new HttpError(403, "Assignment permission is required.");
    await enforceDuplicatePolicy(supabase, [input], configuration, user, duplicateOverride === true);
    const { data, error } = await supabase.from("leads").insert({ ...input, assignee_id: input.assignee_id ?? user.id, created_by: user.id, modified_by: user.id }).select("id").single();
    dbError(error);
    return NextResponse.json(data, { status: 201 });
  } catch (error) { return jsonError(error); }
}
