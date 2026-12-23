import type { SupabaseClient } from "@supabase/supabase-js";
import { dealConversionRange, parseDealQuery } from "@/lib/deal-filters";
import { dealScopeOwnerIds, filterDealSnapshot, type DealProfile, type DealWorkspaceData } from "@/lib/deals";
import { HttpError } from "@/lib/server/auth";
import { fetchDealPage, fetchDealSnapshot } from "@/lib/server/deals";
import { databaseError } from "@/lib/server/operational";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type { CurrentUser } from "@/lib/types";

export async function fetchDealWorkspace(supabase: SupabaseClient, user: CurrentUser, search: URLSearchParams): Promise<DealWorkspaceData> {
  if (!["counselor", "team_lead", "manager", "accounts", "admin", "super_admin"].includes(user.profile.role)) throw new HttpError(403, "You do not have permission to view deals.");
  const parsed = parseDealQuery(search);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues.map(issue => issue.message).join(" "));
  const { filters, page } = parsed.data;
  const timezone = process.env.CRM_TIMEZONE || "Asia/Kolkata";
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
  const admin = getSupabaseAdminClient();
  const [{ data: stageData, error: stageError }, { data: profileData, error: profileError }] = await Promise.all([
    admin.from("lead_stages").select("id,name"),
    admin.from("profiles").select("id,full_name,role,reporting_to,status,deleted_at"),
  ]);
  databaseError(stageError);
  databaseError(profileError);
  const stages = (stageData ?? []).filter(stage => ["closed won", "already enrolled"].includes(stage.name.toLowerCase()));
  const profiles: DealProfile[] = (profileData ?? [])
    .filter(profile => profile.full_name && !profile.deleted_at)
    .map(profile => ({
      id: profile.id, fullName: profile.full_name, role: profile.role,
      reportingTo: profile.reporting_to, status: profile.status === "inactive" ? "inactive" : "active",
    }));
  const fullSnapshot = await fetchDealSnapshot(admin, stages);
  const dates = dealConversionRange(filters, today);
  const selected = stages.filter(stage => filters.stage === "all" || stage.name.toLowerCase() === filters.stage.replaceAll("_", " "));
  const scopeOwnerIds = dealScopeOwnerIds(user.id, user.profile.role, profiles);
  const snapshot = fullSnapshot && scopeOwnerIds
    ? fullSnapshot.filter(record => scopeOwnerIds.has(record.converted_by_id ?? ""))
    : fullSnapshot;
  const result = snapshot ? filterDealSnapshot(snapshot, stages, filters, page, today, timezone, profiles)
    : await fetchDealPage(admin, selected, page, dates ? { ...dates, timezone } : null, profiles, filters, scopeOwnerIds);
  const canAssign = user.profile.role === "super_admin" && user.permissions.includes("leads.edit")
    && user.permissions.includes("leads.assign");
  const visibleProfileIds = scopeOwnerIds
    ? new Set([...scopeOwnerIds, ...result.leads.flatMap(lead => [lead.assignee_id, lead.converted_by_id]).filter((id): id is string => !!id)])
    : null;
  const visibleProfiles = visibleProfileIds ? profiles.filter(profile => visibleProfileIds.has(profile.id)) : profiles;
  return { result, snapshot, stages, profiles: visibleProfiles, canAssign, filters, page, timezone, today, loadedAt: Date.now() };
}
