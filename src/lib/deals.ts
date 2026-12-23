import { z } from "zod";
import { dealConversionRange, type DealFilters } from "@/lib/deal-filters";

export const dealPageSize = 50;
export const dealRecordSchema = z.object({
  id: z.string(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable(),
  course: z.string().nullable(), stage_id: z.string(), created_at: z.string().datetime({ offset: true }),
  assignee_id: z.string().nullable().optional().default(null),
  converted_by_id: z.string().nullable().optional().default(null),
  custom_fields: z.record(z.string(), z.string()).nullable().optional().default(null),
  closure_fee: z.union([z.number(), z.string()]).nullable().optional().default(null),
});
export type DealRecord = z.infer<typeof dealRecordSchema>;
export type DealStage = { id: string; name: string };
export type DealProfile = {
  id: string; fullName: string; role: string; reportingTo: string | null;
  status: "active" | "inactive";
};
export type DealSnapshotRecord = DealRecord & { converted_at: string | null; converted_by_id: string | null };
export const DEAL_OWNER_FIELD = "__deal_owner_id";

export function dealOwnerOverride(fields: Record<string, string> | null | undefined) {
  const value = fields?.[DEAL_OWNER_FIELD];
  return value || null;
}
export type DealBreakdownItem = {
  kind: "manager" | "team" | "owner"; id: string; name: string;
  deals: number; achievedFee: number; parentId: string | null;
};
export type DealSummary = { achievedFee: number };
export type DealPageResult = {
  leads: DealRecord[]; counts: { stage_id: string; total: number }[];
  summary?: DealSummary; breakdown?: DealBreakdownItem[];
};
export type DealWorkspaceData = {
  result: DealPageResult; snapshot: DealSnapshotRecord[] | null; stages: DealStage[];
  profiles: DealProfile[]; canAssign: boolean;
  filters: DealFilters; page: number; timezone: string; today: string; loadedAt: number;
};

export function dealScopeOwnerIds(userId: string, role: string, profiles: DealProfile[]) {
  if (["accounts", "admin", "super_admin"].includes(role)) return null;
  if (role === "counselor") return new Set([userId]);
  if (!["team_lead", "manager"].includes(role)) return new Set<string>();
  const visible = new Set([userId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const profile of profiles) {
      if (profile.reportingTo && visible.has(profile.reportingTo) && !visible.has(profile.id)) {
        visible.add(profile.id);
        changed = true;
      }
    }
  }
  return visible;
}

export function dealProfileHierarchy(profileId: string, profiles: DealProfile[]) {
  const byId = new Map(profiles.map(profile => [profile.id, profile]));
  const visited = new Set<string>();
  let current = byId.get(profileId);
  let managerId: string | null = null;
  let teamId: string | null = null;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.role === "manager" && !managerId) managerId = current.id;
    if (current.role === "team_lead" && !teamId) teamId = current.id;
    current = current.reportingTo ? byId.get(current.reportingTo) : undefined;
  }
  return { managerId, teamId };
}

export function dealProfileMatches(profileId: string | null, profiles: DealProfile[], filters: Pick<DealFilters, "manager" | "team" | "owner">) {
  if (!filters.manager && !filters.team && !filters.owner) return true;
  if (!profileId) return false;
  if (filters.owner && profileId !== filters.owner) return false;
  const hierarchy = dealProfileHierarchy(profileId, profiles);
  return (!filters.manager || hierarchy.managerId === filters.manager)
    && (!filters.team || hierarchy.teamId === filters.team);
}

export function summarizeDeals(
  records: Array<Pick<DealRecord, "stage_id" | "converted_by_id" | "closure_fee">>,
  stages: DealStage[], profiles: DealProfile[],
) {
  const stageNames = new Map(stages.map(stage => [stage.id, stage.name.toLowerCase()]));
  const people = new Map(profiles.map(profile => [profile.id, profile]));
  const totals = new Map<string, DealBreakdownItem>();
  let achievedFee = 0;
  function add(kind: DealBreakdownItem["kind"], id: string, parentId: string | null, fee: number) {
    const name = people.get(id)?.fullName ?? "Former owner";
    const previous = totals.get(`${kind}:${id}`) ?? { kind, id, name, deals: 0, achievedFee: 0, parentId };
    previous.deals++;
    previous.achievedFee += fee;
    totals.set(`${kind}:${id}`, previous);
  }
  for (const lead of records) {
    if (stageNames.get(lead.stage_id) !== "closed won") continue;
    const parsedFee = Number(lead.closure_fee);
    const fee = Number.isFinite(parsedFee) ? parsedFee : 0;
    achievedFee += fee;
    const ownerId = lead.converted_by_id;
    if (!ownerId) continue;
    const hierarchy = dealProfileHierarchy(ownerId, profiles);
    add("owner", ownerId, hierarchy.teamId, fee);
    if (hierarchy.teamId) add("team", hierarchy.teamId, hierarchy.managerId, fee);
    if (hierarchy.managerId) add("manager", hierarchy.managerId, null, fee);
  }
  return {
    summary: { achievedFee },
    breakdown: [...totals.values()].sort((a, b) =>
      b.achievedFee - a.achievedFee || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)),
  };
}

export function filterDealSnapshot(
  snapshot: DealSnapshotRecord[], stages: DealStage[], filters: DealFilters,
  page: number, today: string, timezone: string, profiles: DealProfile[] = [],
  scopeOwnerIds: Set<string> | null = null,
): DealPageResult {
  const selected = stages.filter(stage => ["closed won", "already enrolled"].includes(stage.name.toLowerCase())
    && (filters.stage === "all" || stage.name.toLowerCase() === filters.stage.replaceAll("_", " ")));
  const totals = new Map(selected.map(stage => [stage.id, 0]));
  const dates = dealConversionRange(filters, today);
  const formatter = dates ? new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }) : null;
  const matching = snapshot.filter(lead => {
    if (!totals.has(lead.stage_id)) return false;
    if (scopeOwnerIds && !scopeOwnerIds.has(lead.converted_by_id ?? "")) return false;
    if (!dealProfileMatches(lead.converted_by_id ?? null, profiles, filters)) return false;
    if (dates && formatter) {
      if (!lead.converted_at) return false;
      const parts = formatter.formatToParts(new Date(lead.converted_at));
      const day = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value.padStart(type === "year" ? 4 : 2, "0")).join("-");
      if (day < dates.from || day > dates.to) return false;
    }
    totals.set(lead.stage_id, totals.get(lead.stage_id)! + 1);
    return true;
  }).sort((a, b) =>
    (Date.parse(b.converted_at ?? "") || 0) - (Date.parse(a.converted_at ?? "") || 0)
    || Date.parse(b.created_at) - Date.parse(a.created_at)
    || b.id.localeCompare(a.id));
  const offset = (page - 1) * dealPageSize;
  const analytics = summarizeDeals(matching, stages, profiles);
  return {
    leads: matching.slice(offset, offset + dealPageSize + 1),
    counts: [...totals].map(([stage_id, total]) => ({ stage_id, total })),
    ...analytics,
  };
}
