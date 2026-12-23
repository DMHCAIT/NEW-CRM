import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { HttpError } from "@/lib/server/auth";
import { databaseError } from "@/lib/server/operational";
import {
  dealOwnerOverride, dealPageSize, dealProfileMatches, dealRecordSchema, summarizeDeals,
  type DealProfile, type DealSnapshotRecord, type DealStage,
} from "@/lib/deals";
import type { DealFilters } from "@/lib/deal-filters";

const pageSize = dealPageSize;
const scanSize = 500;
const fields = "id,name,email,phone,course,stage_id,assignee_id,closure_fee,custom_fields,created_at";
const timestamp = z.string().datetime({ offset: true });
const recordSchema = dealRecordSchema;
const compactRecordSchema = z.object({
  id: z.string(), stage_id: z.string(), assignee_id: z.string().nullable().optional().default(null),
  converted_by_id: z.string().nullable().optional().default(null),
  closure_fee: z.union([z.number(), z.string()]).nullable().optional().default(null),
  custom_fields: z.record(z.string(), z.string()).nullable().optional().default(null),
  created_at: timestamp,
});
const projectionSchema = compactRecordSchema.extend({
  conversion: z.array(z.object({ created_at: timestamp, user_id: z.string().nullable() })).max(1),
});
type Stage = DealStage;
type DateRange = { from: string; to: string; timezone: string };

function readResult<T>(schema: z.ZodType<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new HttpError(500, "Deal results could not be loaded. Please retry.");
  return parsed.data;
}

function exactCount(count: number | null) {
  if (count === null) throw new HttpError(500, "Deal totals could not be loaded. Please retry.");
  return count;
}

function stageEntryFilter(stageId: string) {
  return `type.eq.created,and(type.eq.updated,meta->previous_stage_id.not.is.null,or(meta->>previous_stage_id.is.null,meta->>previous_stage_id.neq.${stageId}))`;
}

export async function fetchDealSnapshot(supabase: SupabaseClient, stages: Stage[]): Promise<DealSnapshotRecord[] | null> {
  const selected = stages.filter(stage => ["closed won", "already enrolled"].includes(stage.name.toLowerCase()));
  if (!selected.length) return [];
  const stageIds = selected.map(stage => z.guid().parse(stage.id));
  const aliases = selected.map((_, index) => `conversion_${index}`);
  const conversionSchema = z.array(z.object({ created_at: timestamp, user_id: z.string().nullable() })).max(1);
  const rows: DealSnapshotRecord[] = [];
  let available: number;
  do {
    let query = supabase.from("leads")
      .select(`${fields},${aliases.map(alias => `${alias}:activities(created_at,user_id)`).join(",")}`, { count: "exact" })
      .in("stage_id", stageIds).eq("is_archived", false).is("merged_into_id", null);
    for (const [index, stageId] of stageIds.entries()) {
      const alias = aliases[index];
      query = query.eq(`${alias}.meta->>stage_id`, stageId).or(stageEntryFilter(stageId), { referencedTable: alias })
        .order("created_at", { referencedTable: alias, ascending: false }).order("id", { referencedTable: alias, ascending: false })
        .limit(1, { referencedTable: alias });
    }
    const { data, error, count } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(rows.length, 500);
    databaseError(error);
    available = exactCount(count);
    if (available > 500) return null;
    const records = readResult(recordSchema.passthrough().array(), data);
    if (!records.length && rows.length < available) throw new HttpError(500, "Deals could not be fully loaded. Please retry.");
    for (const record of records) {
      const index = stageIds.indexOf(record.stage_id);
      if (index < 0) throw new HttpError(500, "Unexpected deal stage. Please retry.");
      const conversion = readResult(conversionSchema, record[aliases[index]]);
      rows.push({
        ...readResult(recordSchema, record), converted_at: conversion[0]?.created_at ?? null,
        converted_by_id: dealOwnerOverride(record.custom_fields) ?? conversion[0]?.user_id ?? null,
      });
    }
  } while (rows.length < available);
  return rows;
}

export async function fetchDealPage(
  supabase: SupabaseClient, stages: Stage[], page: number, dates: DateRange | null,
  profiles: DealProfile[] = [], filters: Pick<DealFilters, "manager" | "team" | "owner"> = { manager: "", team: "", owner: "" },
  scopeOwnerIds: Set<string> | null = null,
) {
  const selected = stages.filter(stage => ["closed won", "already enrolled"].includes(stage.name.toLowerCase()));
  const stageIds = selected.map(stage => stage.id);
  if (!stageIds.length) return { leads: [], counts: [] };
  const offset = (page - 1) * pageSize;
  const base = (columns: string, count?: "exact") => {
    const query = supabase.from("leads").select(columns, { count })
      .in("stage_id", stageIds).eq("is_archived", false).is("merged_into_id", null);
    return query;
  };
  if (!dates) {
    const scanned = await Promise.all(selected.map(async stage => {
      const stageId = z.guid().parse(stage.id);
      const records: z.infer<typeof projectionSchema>[] = [];
      let available: number;
      do {
        const query = base("id,stage_id,assignee_id,closure_fee,custom_fields,created_at,conversion:activities(created_at,user_id)", "exact")
          .eq("stage_id", stageId).eq("conversion.meta->>stage_id", stageId)
          .or(stageEntryFilter(stageId), { referencedTable: "conversion" });
        const { data, error, count } = await query
          .order("created_at", { referencedTable: "conversion", ascending: false })
          .order("id", { referencedTable: "conversion", ascending: false })
          .limit(1, { referencedTable: "conversion" })
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .range(records.length, records.length + scanSize - 1);
        databaseError(error);
        available = exactCount(count);
        const pageRecords = readResult(projectionSchema.array(), data);
        if (!pageRecords.length && records.length < available) throw new HttpError(500, "Deals could not be fully loaded. Please retry.");
        records.push(...pageRecords.map(record => ({
          ...record, converted_by_id: dealOwnerOverride(record.custom_fields) ?? record.conversion[0]?.user_id ?? null,
        })));
      } while (records.length < available);
      return { stage_id: stageId, records: records.filter(record =>
        (!scopeOwnerIds || scopeOwnerIds.has(record.converted_by_id ?? ""))
        && dealProfileMatches(record.converted_by_id, profiles, filters)) };
    }));
    const records = scanned.flatMap(stage => stage.records)
      .sort((a, b) =>
        (Date.parse(b.conversion[0]?.created_at ?? "") || 0) - (Date.parse(a.conversion[0]?.created_at ?? "") || 0)
        || Date.parse(b.created_at) - Date.parse(a.created_at)
        || b.id.localeCompare(a.id));
    const counts = scanned.map(stage => ({ stage_id: stage.stage_id, total: stage.records.length }));
    const ids = records.slice(offset, offset + pageSize + 1).map(record => record.id);
    if (!ids.length) return { leads: [], counts, ...summarizeDeals(records, selected, profiles) };
    const { data, error } = await base(fields).in("id", ids)
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    databaseError(error);
    const byId = new Map(records.map(record => [record.id, record]));
    const leadsById = new Map(readResult(recordSchema.array(), data).map(lead => [lead.id, lead]));
    const leads = ids.flatMap(id => {
      const lead = leadsById.get(id);
      return lead ? [{ ...lead, converted_by_id: byId.get(id)?.converted_by_id ?? null }] : [];
    });
    return {
      leads, counts,
      ...summarizeDeals(records, selected, profiles),
    };
  }

  // Widen UTC bounds for timezone offsets, then check exact local dates against the latest entry.
  const earliest = new Date(`${dates.from}T00:00:00Z`);
  earliest.setUTCDate(earliest.getUTCDate() - 1);
  const latest = new Date(`${dates.to}T00:00:00Z`);
  latest.setUTCDate(latest.getUTCDate() + 2);
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: dates.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const scanned = await Promise.all(selected.map(async stage => {
    const stageId = z.guid().parse(stage.id);
    const matches: z.infer<typeof projectionSchema>[] = [];
    let from = 0;
    let available: number;
    do {
      const entryFilter = stageEntryFilter(stageId);
      let query = base("id,stage_id,assignee_id,closure_fee,custom_fields,created_at,candidate:activities!inner(),conversion:activities(created_at,user_id)", "exact").eq("stage_id", stageId);
      for (const alias of ["candidate", "conversion"]) {
        query = query.eq(`${alias}.meta->>stage_id`, stageId).or(entryFilter, { referencedTable: alias });
      }
      if (earliest.getUTCFullYear() > 0) query = query.gte("candidate.created_at", earliest.toISOString());
      if (latest.getUTCFullYear() <= 9999) query = query.lt("candidate.created_at", latest.toISOString());
      // Only candidates are date-bounded: a later re-entry must still supersede an earlier conversion.
      const { data, error, count } = await query
        .order("created_at", { referencedTable: "conversion", ascending: false })
        .order("id", { referencedTable: "conversion", ascending: false })
        .limit(1, { referencedTable: "conversion" })
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(from, from + scanSize - 1);
      databaseError(error);
      const records = readResult(projectionSchema.array(), data);
      available = exactCount(count);
      if (!records.length && from < available) throw new HttpError(500, "Conversion dates could not be fully loaded. Please retry.");
      from += records.length;
      for (const record of records) {
        const conversion = record.conversion[0];
        if (!conversion) continue;
        const parts = formatter.formatToParts(new Date(conversion.created_at));
        const day = ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value.padStart(type === "year" ? 4 : 2, "0")).join("-");
        if (day < dates.from || day > dates.to) continue;
        matches.push({ ...readResult(projectionSchema, record), converted_by_id: dealOwnerOverride(record.custom_fields) ?? record.conversion[0]?.user_id ?? null });
      }
    } while (from < available);
    const matching = matches.filter(record =>
      (!scopeOwnerIds || scopeOwnerIds.has(record.converted_by_id ?? ""))
      && dealProfileMatches(record.converted_by_id, profiles, filters));
    return { stage_id: stageId, total: matching.length, matches: matching };
  }));
  const records = scanned.flatMap(stage => stage.matches)
    .sort((a, b) =>
      (Date.parse(b.conversion[0]?.created_at ?? "") || 0) - (Date.parse(a.conversion[0]?.created_at ?? "") || 0)
      || Date.parse(b.created_at) - Date.parse(a.created_at)
      || b.id.localeCompare(a.id));
  const ids = records.slice(offset, offset + pageSize + 1).map(record => record.id);
  const counts = scanned.map(({ stage_id, total }) => ({ stage_id, total }));
  if (!ids.length) return { leads: [], counts, ...summarizeDeals(records, selected, profiles) };
  const { data, error } = await base(fields).in("id", ids)
    .order("created_at", { ascending: false }).order("id", { ascending: false });
  databaseError(error);
  const leadsById = new Map(readResult(recordSchema.array(), data).map(lead => [lead.id, lead]));
  const byId = new Map(records.map(record => [record.id, record]));
  return {
    leads: ids.flatMap(id => {
      const lead = leadsById.get(id);
      return lead ? [{ ...lead, converted_by_id: byId.get(id)?.converted_by_id ?? null }] : [];
    }),
    counts, ...summarizeDeals(records, selected, profiles),
  };
}
