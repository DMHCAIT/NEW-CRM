"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { SearchableDropdown } from "@/components/searchable-dropdown";
import { ApiError, apiRequest, getApiReadSnapshot, getCachedApiRead, getPendingApiRead, seedApiRead, type StageRow } from "@/lib/crm-data";
import type { CurrentUser, Lead, Profile } from "@/lib/types";
import { FILTER_FIELDS, RECENT_VISIT_SOURCES, criterionError, criterionIsActive, defaultOperator, operatorNeedsValue, operatorsForField, type FilterField, type SavedLeadFilter } from "@/lib/lead-filters";
import type { LeadConfiguration } from "@/lib/live-leads";
import { DEFAULT_LEAD_PICKLISTS, type LeadPicklistKey } from "@/lib/lead-picklists";
import type { LeadCursor, LeadPage } from "@/lib/server/lead-query";

export type LiveLeadData = {
  leads: Lead[]; stages: StageRow[]; profiles: Profile[]; modifiers: string[]; user: CurrentUser;
  filters: { id: string; name: string; filter_json: SavedLeadFilter; pinned_to_dashboard: boolean }[];
  columns: string[] | null;
  configuration: LeadConfiguration;
  hasMore: boolean;
  nextCursor: LeadCursor | null;
  total?: number;
};

export type LiveLeadSnapshot<T = LiveLeadData> = { data: T; updatedAt: number };

let leadMetadataPath = "";

function getLeadListMetadata(maxAgeMs = 30000, read: typeof getCachedApiRead = getCachedApiRead) {
  return read<LiveLeadData>(leadQueryPath(emptyFilter(), { pageSize: 100 }), maxAgeMs)
    ?? read<LiveLeadData>(leadQueryPath(emptyFilter()), maxAgeMs)
    ?? (leadMetadataPath ? read<LiveLeadData>(leadMetadataPath, maxAgeMs) : undefined);
}

export async function loadLeadListData(path: string, options: { maxAgeMs: number }): Promise<LiveLeadData> {
  const cached = options.maxAgeMs > 0 ? getCachedApiRead<LiveLeadData>(path, options.maxAgeMs) : undefined;
  if (cached !== undefined) return cached;
  const pending = options.maxAgeMs > 0 ? getPendingApiRead<LiveLeadData>(path) : undefined;
  if (pending) return pending;
  const basePath = leadQueryPath(emptyFilter(), { pageSize: 100 });
  const metadata = options.maxAgeMs > 0 ? getLeadListMetadata(options.maxAgeMs) : undefined;
  if (!metadata || path === basePath) {
    const result = await apiRequest<LiveLeadData>(path, options);
    leadMetadataPath = path;
    return result;
  }
  const params = new URLSearchParams(path.split("?")[1]);
  params.set("metadata", "0");
  const page = await apiRequest<LeadPage>(`/api/leads?${params}`, options);
  return { ...metadata, ...page };
}

export async function loadAllLeadRows(filter: SavedLeadFilter, dashboard = false, options: {
  initialPage?: LeadPage; onPage?: (leads: Lead[]) => void; shouldContinue?: () => boolean;
  sort?: string;
} = {}): Promise<Lead[]> {
  const leads: Lead[] = [];
  const seenCursors = new Set<string>();
  let cursor: LeadCursor | null = options.initialPage?.nextCursor ?? null;
  let offset = options.initialPage?.leads.length ?? 0;
  if (options.initialPage) {
    leads.push(...options.initialPage.leads);
    options.onPage?.(leads);
    if (!options.initialPage.hasMore) return leads;
  }
  for (;;) {
    if (options.shouldContinue && !options.shouldContinue()) return leads;
    const path = leadQueryPath(filter, {
      cursor: options.sort === "followUpDesc" ? null : cursor, dashboard, pageSize: 100,
      sort: options.sort, offset: options.sort === "followUpDesc" ? offset : 0,
    });
    const params = new URLSearchParams(path.split("?")[1]);
    params.set("metadata", "0");
    const page = await apiRequest<LeadPage>(`/api/leads?${params}`, { maxAgeMs: 0 });
    if (options.shouldContinue && !options.shouldContinue()) return leads;
    leads.push(...page.leads);
    offset += page.leads.length;
    options.onPage?.(leads);
    if (!page.hasMore) return leads;
    const nextCursorKey = JSON.stringify(page.nextCursor);
    if (!page.nextCursor || seenCursors.has(nextCursorKey)) {
      throw new Error("Could not load all matching leads because the page cursor did not advance.");
    }
    seenCursors.add(nextCursorKey);
    cursor = page.nextCursor;
  }
}

export function getCachedLeadListData(path: string): LiveLeadData | undefined {
  const cached = getCachedApiRead<LiveLeadData>(path);
  if (cached !== undefined) return cached;
  const metadata = getLeadListMetadata();
  if (!metadata) return undefined;
  const params = new URLSearchParams(path.split("?")[1]);
  params.set("metadata", "0");
  const page = getCachedApiRead<LeadPage>(`/api/leads?${params}`);
  return page ? { ...metadata, ...page } : undefined;
}

function leadDetailRecordsPath(path: string) {
  const url = new URL(path, "http://crm.local");
  url.searchParams.set("metadata", "0");
  return `${url.pathname}${url.search}`;
}

function getLeadDetailMetadata(path: string, maxAgeMs: number, read: typeof getCachedApiRead = getCachedApiRead) {
  const overviewPath = `${path.split("?")[0]}?section=overview`;
  return getLeadListMetadata(maxAgeMs, read)
    ?? read<Pick<LiveLeadData, "stages" | "profiles" | "configuration">>(overviewPath, maxAgeMs);
}

function readLeadDetail<T>(path: string, maxAgeMs: number, read: typeof getCachedApiRead): T | undefined {
  const cached = read<T>(path, maxAgeMs);
  if (cached !== undefined) return cached;
  const url = new URL(path, "http://crm.local");
  if (url.searchParams.get("section") !== "workspace") {
    const workspacePath = `${url.pathname}?section=workspace`;
    const workspace = readLeadDetail<T & { sectionErrors?: Record<string, string> }>(workspacePath, maxAgeMs, read);
    const section = url.searchParams.get("section") ?? "overview";
    const errorKey = url.searchParams.get("history") === "1" ? "history" : section;
    if (workspace && !workspace.sectionErrors?.[errorKey]) return workspace;
    if (["invoices", "courses", "calls"].includes(section) && url.searchParams.get("history") !== "1") {
      const overview = readLeadDetail<T>(`${url.pathname}?section=overview`, maxAgeMs, read);
      if (overview !== undefined) return overview;
    }
  }
  const metadata = getLeadDetailMetadata(path, maxAgeMs, read);
  const detail = metadata ? read<T>(leadDetailRecordsPath(path), maxAgeMs) : undefined;
  return metadata && detail !== undefined
    ? { stages: metadata.stages, profiles: metadata.profiles, configuration: metadata.configuration, ...detail }
    : undefined;
}

export function getCachedLeadDetail<T>(path: string, maxAgeMs = 30000): T | undefined {
  return readLeadDetail<T>(path, maxAgeMs, getCachedApiRead);
}

export function getLeadDetailSnapshot<T>(path: string): T | undefined {
  return readLeadDetail<T>(path, 300000, getApiReadSnapshot);
}

export async function loadLeadDetailData<T>(path: string, options: { maxAgeMs: number; forceFresh?: boolean }): Promise<T> {
  const cached = options.forceFresh ? undefined : getCachedLeadDetail<T>(path, options.maxAgeMs);
  if (cached !== undefined) return cached;
  const pendingFull = options.maxAgeMs > 0 && !options.forceFresh ? getPendingApiRead<T>(path) : undefined;
  if (pendingFull) return pendingFull;
  const metadata = options.maxAgeMs > 0 && !options.forceFresh ? getLeadDetailMetadata(path, options.maxAgeMs) : undefined;
  const url = new URL(path, "http://crm.local");
  const section = url.searchParams.get("section");
  if (options.maxAgeMs > 0 && !options.forceFresh && section && !["overview", "workspace"].includes(section)) {
    const workspacePath = `${url.pathname}?section=workspace`;
    const full = getPendingApiRead<T & { sectionErrors?: Record<string, string> }>(workspacePath);
    const pending = full ?? (metadata ? getPendingApiRead<T & { sectionErrors?: Record<string, string> }>(leadDetailRecordsPath(workspacePath)) : undefined);
    if (pending) {
      const workspace = await pending;
      const errorKey = url.searchParams.get("history") === "1" ? "history" : section;
      if (!workspace.sectionErrors?.[errorKey]) return {
        ...(metadata ? { stages: metadata.stages, profiles: metadata.profiles, configuration: metadata.configuration } : {}),
        ...workspace,
      };
    }
  }
  if (!metadata) return apiRequest<T>(path, options);
  const detail = await apiRequest<T>(leadDetailRecordsPath(path), options);
  return { stages: metadata.stages, profiles: metadata.profiles, configuration: metadata.configuration, ...detail };
}

export function useLiveLeadData<T = LiveLeadData>(path = "/api/leads", request: (path: string, options: { maxAgeMs: number }) => Promise<T> = apiRequest,
  snapshot: (path: string) => T | undefined = getCachedApiRead, initialData?: LiveLeadSnapshot<T>,
  displaySnapshot: (path: string) => T | undefined = snapshot) {
  const [data, setData] = useState<T | null>(() => initialData?.data ?? snapshot(path) ?? displaySnapshot(path) ?? null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(() => initialData === undefined && snapshot(path) === undefined && displaySnapshot(path) === undefined);
  const [loadedPath, setLoadedPath] = useState(path);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);
  const initialRead = useRef(initialData === undefined ? null : { path, updatedAt: initialData.updatedAt });
  const load = useCallback(async (maxAgeMs: number) => {
    const current = ++requestId.current;
    try {
      const next = await request(path, { maxAgeMs });
      if (current === requestId.current) { setData(next); setLoadedPath(path); setError(""); }
    }
    catch (e) {
      if (current === requestId.current) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setData(null);
          setLoadedPath(path);
        }
        setError(e instanceof Error ? e.message : "Could not load CRM data.");
      }
      throw e;
    }
    finally { if (current === requestId.current) { setLoading(false); setRefreshing(false); } }
  }, [path, request]);
  const latestLoad = useRef(load);
  latestLoad.current = load;
  const reload = useCallback(() => { setRefreshing(true); return latestLoad.current(0); }, []);
  useEffect(() => {
    const sequence = requestId;
    if (initialRead.current?.path === path && Date.now() - initialRead.current.updatedAt < 30000) {
      if (initialData) seedApiRead(path, initialData.data, initialRead.current.updatedAt);
      setLoading(false);
      return () => { sequence.current++; };
    }
    initialRead.current = null;
    const cached = snapshot(path);
    const saved = cached ?? displaySnapshot(path);
    if (saved !== undefined) { setData(saved); setLoadedPath(path); }
    setLoading(saved === undefined);
    setRefreshing(saved !== undefined && cached === undefined);
    void load(30000).catch(() => {});
    return () => { sequence.current++; };
  }, [load, path, snapshot, displaySnapshot, initialData]);
  const prepared = loadedPath !== path ? snapshot(path) ?? displaySnapshot(path) : undefined;
  const acceptData = useCallback((update: (previous: T | null) => T | null) => {
    requestId.current++;
    setData(update); setError("");
    if (loadedPath === path) { setLoading(false); setRefreshing(false); }
    else void latestLoad.current(0).catch(() => {});
  }, [path, loadedPath]);
  return { data: prepared ?? data, error: prepared === undefined ? error : "", loading: prepared !== undefined ? false : loading || loadedPath !== path, refreshing, reload, setError, acceptData };
}

export function useDebouncedValue<T>(value: T, delay = 120, enabled = true) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay, enabled]);
  return settled;
}

export function leadQueryPath(filter: SavedLeadFilter, options: {
  cursor?: LeadCursor | null; dashboard?: boolean; view?: string; pageSize?: number;
  owner?: string; owners?: string[]; stage?: string; sort?: string; offset?: number; count?: boolean;
} = {}, base = "/api/leads") {
  const params = new URLSearchParams();
  if (filter.criteria.length || filter.query || filter.quickView === "My Leads") params.set("filter", JSON.stringify(filter));
  if (typeof window !== "undefined") params.set("timezone", Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (options.cursor) params.set("cursor", JSON.stringify(options.cursor));
  if (options.pageSize && options.pageSize !== 50) params.set("pageSize", String(options.pageSize));
  if (options.dashboard) params.set("dashboard", "1");
  if (options.view) params.set("view", options.view);
  if (options.owner) params.set("owner", options.owner);
  for (const owner of options.owners ?? []) params.append("owner", owner);
  if (options.stage) params.set("stage", options.stage);
  if (options.sort && options.sort !== "newest") params.set("sort", options.sort);
  if (options.offset) params.set("offset", String(options.offset));
  if (options.count) params.set("count", "1");
  const suffix = params.toString();
  return base + (suffix ? `?${suffix}` : "");
}

export function emptyFilter(): SavedLeadFilter {
  return { id: "", name: "", criteria: [], matchMode: "all", query: "", quickView: "All accessible leads" };
}

export function LiveFilterEditor({ filter, onChange, leads, stages = [], profiles = [], modifiers = [], modifiersPending = false, picklists = DEFAULT_LEAD_PICKLISTS }: {
  filter: SavedLeadFilter; onChange: (filter: SavedLeadFilter) => void; leads: Lead[];
  stages?: StageRow[]; profiles?: Profile[]; modifiers?: string[]; modifiersPending?: boolean;
  picklists?: LeadConfiguration["picklists"];
}) {
  const addCondition = () => onChange({ ...filter, criteria: [...filter.criteria, { id: crypto.randomUUID(), field: "stage", operator: "is", value: "" }] });
  return <section className="panel filter-panel" aria-label="Lead filters">
    <div className="panel-heading"><h2><SlidersHorizontal size={15} /> Filters</h2><button type="button" className="text-link filter-reset" onClick={() => onChange(emptyFilter())}><RotateCcw size={12} /> Reset</button></div>
    <div className="filter-content">
      <input className="filter-value-input" type="search" aria-label="Search leads" placeholder="Search leads" value={filter.query} onChange={(e) => onChange({ ...filter, query: e.target.value })} />
      <span className="filter-label">VIEWS</span>
      {["All accessible leads", "My Leads"].map((view) => <button type="button" key={view} className={`filter-option${filter.quickView === view ? " active" : ""}`} aria-pressed={filter.quickView === view} onClick={() => onChange({ ...filter, quickView: view })}>{view}</button>)}
      <div className="criteria-builder">
      <div className="criteria-heading"><span className="filter-label">CONDITIONS</span><button type="button" className="text-link" onClick={addCondition}><Plus size={12} /> Add condition</button></div>
      {filter.criteria.length > 1 && <div className="criteria-match" role="group" aria-label="Condition matching"><span>Match</span>{(["all", "any"] as const).map((mode) => <button type="button" key={mode} className={filter.matchMode === mode ? "selected" : ""} aria-pressed={filter.matchMode === mode} onClick={() => onChange({ ...filter, matchMode: mode })}>{mode === "all" ? "All" : "Any"}</button>)}</div>}
      {filter.criteria.map((c, index) => {
      const field = FILTER_FIELDS.find((f) => f.key === c.field);
      const kind = field?.kind;
      const selectedValues = ["in", "not_in"].includes(c.operator) ? c.value.split("\n").filter(Boolean) : c.value ? [c.value] : [];
      const fieldKey = c.field;
      const picklistKey: Partial<Record<FilterField, LeadPicklistKey>> = {
        country: "country", qualification: "qualification", speciality: "speciality",
        category: "category", course: "course", source: "source",
      };
      const configured = fieldKey === "recentVisitSource" ? [...RECENT_VISIT_SOURCES] : fieldKey === "stage" ? stages.map(stage => stage.name)
        : fieldKey === "assignee" ? profiles.map(profile => profile.fullName)
          : fieldKey === "modifiedBy" ? modifiersPending ? selectedValues : modifiers
          : picklistKey[fieldKey] ? picklists[picklistKey[fieldKey]!] ?? DEFAULT_LEAD_PICKLISTS[picklistKey[fieldKey]!] : [];
      const values = fieldKey === "untouched" || fieldKey === "recentVisitSource" || fieldKey === "modifiedBy" ? [] : leads.map(lead => String(lead[fieldKey] ?? ""));
      const options = (fieldKey === "recentVisitSource" ? [...RECENT_VISIT_SOURCES] : [...new Set([...configured, ...values, ...(fieldKey === "modifiedBy" ? [] : selectedValues)].filter(Boolean))].sort()).map(value => ({ value, label: value }));
      const unavailableModifiers = fieldKey === "modifiedBy" && !modifiersPending ? selectedValues.filter(value => !modifiers.includes(value)) : [];
      const operators = operatorsForField(c.field);
      if (!operators.some(operator => operator.value === c.operator)) operators.push({ value: c.operator, label: c.operator.replaceAll("_", " ") });
      const patch = (value: Partial<typeof c>) => onChange({ ...filter, criteria: filter.criteria.map((item) => item.id === c.id ? { ...item, ...value } : item) });
      return <div className="filter-criterion" key={c.id}>
        {index > 0 && <span className="criterion-join">{filter.matchMode === "all" ? "AND" : "OR"}</span>}
        <div className="criterion-topline"><span>Condition {index + 1}</span><button type="button" className="saved-filter-delete" aria-label="Remove condition" onClick={() => onChange({ ...filter, criteria: filter.criteria.filter((item) => item.id !== c.id) })}><X size={13} /></button></div>
        <SearchableDropdown ariaLabel="Filter field" placeholder="Choose field" value={c.field} options={FILTER_FIELDS.map(f => ({ value: f.key, label: f.label }))} onChange={value => {
          const next = FILTER_FIELDS.find(f => f.key === value);
          if (next) patch({ field: next.key, operator: defaultOperator(next.key), value: "", secondValue: "" });
        }} />
        <SearchableDropdown ariaLabel="Filter operator" placeholder="Choose operator" value={c.operator} options={operators} onChange={value => {
          const next = operators.find(operator => operator.value === value);
          if (next) patch({ operator: next.value, value: "", secondValue: "" });
        }} />
        {operatorNeedsValue(c.operator) && <>
          {kind === "choice" && ["is", "is_not", "in", "not_in"].includes(c.operator)
            ? ["in", "not_in"].includes(c.operator)
              ? <><SearchableDropdown multiple ariaLabel="Filter values" placeholder="Choose values" value={selectedValues} options={options} disabled={fieldKey === "modifiedBy" && modifiersPending} showMissingValues={fieldKey === "modifiedBy"} onChange={values => patch({ value: values.join("\n") })} />
                {unavailableModifiers.map(value => <button type="button" className="text-link" key={value} onClick={() => patch({ value: selectedValues.filter(selected => selected !== value).join("\n") })}>Remove unavailable editor: {value}</button>)}</>
              : <SearchableDropdown ariaLabel="Filter value" placeholder="Choose a value" value={c.value} options={options} disabled={fieldKey === "modifiedBy" && modifiersPending} showMissingValues={fieldKey === "modifiedBy"} onChange={value => patch({ value })} />
            : ["in", "not_in"].includes(c.operator) ? <textarea aria-label="Filter values, one per line" placeholder="One value per line" value={c.value} onChange={event => patch({ value: event.target.value })} />
            : <input className="filter-value-input" aria-label="Filter value" placeholder={kind === "date" || kind === "boolean" ? undefined : "Enter a value"} type={["last_days", "next_days"].includes(c.operator) ? "number" : kind === "date" || kind === "boolean" ? "date" : "text"} min={["last_days", "next_days"].includes(c.operator) ? 1 : undefined} value={c.value} onChange={(e) => patch({ value: e.target.value })} />}
        </>}
        {["between", "not_between", "custom_date"].includes(c.operator) && <input className="filter-value-input" type="date" aria-label="Filter end date" value={c.secondValue ?? ""} onChange={(e) => patch({ secondValue: e.target.value })} />}
        {criterionIsActive(c) && criterionError(c) && <p className="filter-validation" role="alert">{criterionError(c)}</p>}
      </div>;
    })}
    </div>
    </div>
  </section>;
}

export type LeadDraft = {
  name: string; phone: string; countryCode: string; altPhone: string; email: string; country: string; course: string; qualification: string; speciality: string; category: string;
  source: string; stageId: string | null; assigneeId: string | null; followUpAt: string | null; closureFee: number;
  expectedClosureDate: string | null;
  customFields: Record<string, string>;
  billingAddress?: string;
};
export function leadDraft(lead?: Lead & { customFields?: Record<string, string> }): LeadDraft {
  return {
    name: lead?.name ?? "", phone: lead?.phone ?? "", countryCode: lead?.countryCode ?? "", altPhone: lead?.altPhone ?? "", email: lead?.email ?? "",
    country: lead?.country ?? "", course: lead?.course ?? "", qualification: lead?.qualification ?? "", speciality: lead?.speciality ?? "", category: lead?.category ?? "",
    source: lead?.source ?? "", stageId: lead?.stageId ?? null, assigneeId: lead?.assigneeId ?? null,
    followUpAt: lead?.followUpAt ?? null, closureFee: lead?.closureFee ?? 0, expectedClosureDate: lead?.expectedClosureDate ?? null,
    customFields: lead?.customFields ?? {},
    billingAddress: lead?.billingAddress ?? "",
  };
}

type DuplicateMatch = { match_field: "phone" | "email"; lead_id: string | null; lead_name: string | null; assignee: string; in_bucket: boolean };

export function LeadForm({ initial, stages, profiles, canAssign, onSave, busy, submitLabel = "Save lead", fields = [], picklists = DEFAULT_LEAD_PICKLISTS, newLead = false, canEnable = false, onEnable }: {
  initial: LeadDraft; stages: StageRow[]; profiles: Profile[]; canAssign: boolean;
  onSave: (draft: LeadDraft) => Promise<void>; busy: boolean; submitLabel?: string;
  fields?: LeadConfiguration["fields"];
  picklists?: LeadConfiguration["picklists"];
  newLead?: boolean;
  canEnable?: boolean;
  onEnable?: (leadId: string, stageId: string, draft: LeadDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  useEffect(() => { setDraft(initial); }, [initial]);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [enableLead, setEnableLead] = useState<{ id: string; field: "phone" | "email" } | null>(null);
  const [enableStage, setEnableStage] = useState("");
  const duplicateLookup = useDebouncedValue(JSON.stringify([draft.phone, draft.countryCode, draft.email]), 400, newLead);
  const [duplicateResultKey, setDuplicateResultKey] = useState(duplicateLookup);
  const [duplicateError, setDuplicateError] = useState("");
  useEffect(() => {
    if (!newLead) return;
    const [phone, countryCode, email] = JSON.parse(duplicateLookup) as string[];
    if (phone.replace(/\D/g, "").length < 7 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setDuplicates([]); setDuplicateError(""); setDuplicateResultKey(duplicateLookup); return;
    }
    let cancelled = false;
    apiRequest<{ matches: DuplicateMatch[] }>(`/api/leads/duplicates?${new URLSearchParams({ phone, countryCode, email })}`)
      .then((result) => { if (!cancelled) { setDuplicates(result.matches); setDuplicateError(""); setDuplicateResultKey(duplicateLookup); } })
      .catch(() => { if (!cancelled) { setDuplicates([]); setDuplicateError("Could not check for duplicate leads. Edit the phone or email to retry."); setDuplicateResultKey(duplicateLookup); } });
    return () => { cancelled = true; };
  }, [duplicateLookup, newLead]);
  const renderDuplicates = (field: "phone" | "email") => {
    if (duplicateLookup !== JSON.stringify([draft.phone, draft.countryCode, draft.email]) || duplicateResultKey !== duplicateLookup) return null;
    const unique = new Map<string, DuplicateMatch>();
    for (const match of duplicates) {
      if (match.lead_id && !match.in_bucket && !(canEnable && onEnable
        && match.assignee.trim().toLowerCase() === "dmhca sales")) continue;
      const key = match.lead_id ?? `${match.assignee.toLowerCase()}:${match.match_field}`;
      if (!unique.has(key)) unique.set(key, match);
    }
    const matches = [...unique.values()].filter(match => match.match_field === field);
    if (!matches.length) return null;
    return <div className="helper-banner lead-duplicate-hint" role="alert">{matches.map((match, index) => {
      const assignee = match.assignee?.trim() || "Unassigned";
      const leadId = match.lead_id;
      return !leadId
        ? <p key={index}>Duplicate: this {field} matches a lead that is not available to view. Contact an administrator for assistance.</p>
        : match.in_bucket
        ? <p key={index}>Duplicate: this {field} already exists in your bucket{match.lead_name ? ` (${match.lead_name})` : ""} and is assigned to <strong>{assignee}</strong>. <Link href={`/leads/${match.lead_id}`} prefetch={false} className="text-link">View lead</Link></p>
        : canEnable && onEnable && leadId && assignee.toLowerCase() === "dmhca sales"
        ? <div key={index}>
          <p>Duplicate: this {field} already exists and is assigned to <strong>{assignee}</strong>.{" "}
            <button type="button" className="text-link" disabled={busy} onClick={() => { setEnableLead({ id: leadId, field }); setEnableStage(""); }}>Enable</button>
          </p>
          {enableLead?.id === leadId && enableLead.field === field && <div>
            <label htmlFor={`enable-stage-${field}`}>Choose a stage for the existing lead</label>{" "}
            <select id={`enable-stage-${field}`} value={enableStage} disabled={busy} onChange={event => setEnableStage(event.target.value)}>
              <option value="">Choose stage</option>
              {stages.filter(stage => stage.is_active).map(stage => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
            </select>{" "}
            <button type="button" className="button button-primary" disabled={busy || !enableStage} onClick={() => void onEnable(leadId, enableStage, draft)}>{busy ? "Enabling..." : "Confirm enable"}</button>{" "}
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => setEnableLead(null)}>Cancel</button>
          </div>}
        </div>
        : <p key={index}>Duplicate: this {field} already exists and is assigned to <strong>{assignee}</strong>.</p>;
    })}</div>;
  };
  const createRequired = ["name", "email", "countryCode", "phone", "country", "qualification", "category", "course", "source", "stage"] as const;
  const labels: Record<string, string> = {
    name: "Name", email: "Email", countryCode: "Country code", phone: "Phone", country: "Country",
    qualification: "Qualification", speciality: "Speciality", category: "Category", course: "Course", source: "Source", stage: "Stage",
    assignee: "Assignee", closureFee: "Expected closure fee", altPhone: "Alternate phone", followUpAt: "Next follow-up",
  };
  const legacyChoice = (key: LeadPicklistKey, current: string) => {
    const values = picklists[key] ?? DEFAULT_LEAD_PICKLISTS[key];
    return current && !values.includes(current) ? [...values, current] : values;
  };
  const renderTextField = (field: "name" | "email" | "phone" | "altPhone") => {
    const required = newLead && createRequired.includes(field as typeof createRequired[number]);
    return <div className="form-field" key={field}><label htmlFor={`lead-${field}`}>{labels[field]}{required && <span className="live-lead-required" aria-hidden="true"> *</span>}</label>
      <input id={`lead-${field}`} required={required || field === "name" || field === "phone"} type={field === "email" ? "email" : field.toLowerCase().includes("phone") ? "tel" : "text"} value={draft[field]} maxLength={field === "email" ? 254 : field.toLowerCase().includes("phone") ? 30 : 200} onChange={(e) => { setEnableLead(null); setDraft({ ...draft, [field]: e.target.value }); }} />
            {(field === "phone" || field === "email") && renderDuplicates(field)}
          </div>;
  };
  const renderPicklist = (field: LeadPicklistKey, required = false) => {
    const options = legacyChoice(field, draft[field]).map((value) => ({ value, label: value }));
    return <div className="form-field" key={field}><label htmlFor={`lead-${field}`}>{labels[field]}{required && <span className="live-lead-required" aria-hidden="true"> *</span>}</label>
      <SearchableDropdown id={`lead-${field}`} ariaLabel={labels[field]} placeholder={`Choose ${labels[field].toLocaleLowerCase()}`} value={draft[field]} options={options} required={required} openDirection="down" optionsMaxHeight={136} onChange={(value) => { if (field === "countryCode") setEnableLead(null); setDraft({ ...draft, [field]: value }); }} />
    </div>;
  };
  const stageOptions = stages.map((stage) => ({ value: stage.id, label: stage.name }));
  if (draft.stageId && !stages.some((stage) => stage.id === draft.stageId)) {
    stageOptions.push({ value: draft.stageId, label: "Inactive stage (unchanged)" });
  }
  const renderStageField = () => <div className="form-field" key="stage"><label htmlFor="lead-stage">Stage</label>
    <SearchableDropdown id="lead-stage" ariaLabel="Stage" placeholder="Choose a stage" value={draft.stageId ?? ""} options={stageOptions} required={newLead} openDirection="down" optionsMaxHeight={136} onChange={(value) => setDraft({ ...draft, stageId: value || null })} />
  </div>;
  const renderAssigneeField = () => <div className="form-field" key="assignee"><label htmlFor="lead-assignee">Assignee</label>
    <SearchableDropdown id="lead-assignee" ariaLabel="Assignee" placeholder="Unassigned" value={draft.assigneeId ?? ""} options={[{ value: "", label: "Unassigned" }, ...profiles.map((profile) => ({ value: profile.id, label: profile.fullName }))]} disabled={!canAssign} openDirection="down" optionsMaxHeight={136} onChange={(value) => setDraft({ ...draft, assigneeId: value || null })} />
  </div>;
  const renderFollowUpField = () => <label className="form-field" key="follow-up"><span>{labels.followUpAt}</span><input type="datetime-local" value={draft.followUpAt ? localInputDate(draft.followUpAt) : ""} onChange={(e) => setDraft({ ...draft, followUpAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>;
  const renderClosureFeeField = () => <label className="form-field" key="closure-fee"><span>{labels.closureFee}</span><input type="number" min="0" step="0.01" value={draft.closureFee} onChange={(e) => setDraft({ ...draft, closureFee: Number(e.target.value) })} /></label>;
  const activeFields = fields.filter((field) => field.active);
  return <form className={`live-lead-form${newLead ? " live-lead-form-new" : ""}`} onSubmit={(e) => { e.preventDefault(); void onSave(draft); }}>
    {newLead && duplicateError && duplicateResultKey === duplicateLookup && duplicateLookup === JSON.stringify([draft.phone, draft.countryCode, draft.email]) && <p className="helper-banner" role="alert">{duplicateError}</p>}
    {renderTextField("name")}
    {renderTextField("email")}
    {newLead && renderPicklist("countryCode", true)}
    {renderTextField("phone")}
    {renderPicklist("country", newLead)}
    {renderPicklist("qualification", newLead)}
    {renderPicklist("category", newLead)}
    {renderPicklist("speciality")}
    {renderPicklist("course", newLead)}
    {renderPicklist("source", newLead)}
    {renderStageField()}
    {renderAssigneeField()}
    {renderClosureFeeField()}
    <label className="form-field"><span>Expected closure date</span><input type="date" value={draft.expectedClosureDate ?? ""} onChange={event => setDraft({ ...draft, expectedClosureDate: event.target.value || null })} /></label>
    {!newLead && renderTextField("altPhone")}
    {renderFollowUpField()}
    {activeFields.map((field, index) => <div className="form-field" key={field.name}>
      <label htmlFor={`lead-custom-${index}`}>{field.name}</label>
      {field.type === "dropdown"
        ? <SearchableDropdown id={`lead-custom-${index}`} ariaLabel={field.name} placeholder={`Choose ${field.name.toLocaleLowerCase()}`} value={draft.customFields[field.name] ?? ""} options={[...new Set([...field.options, draft.customFields[field.name] ?? ""].filter(Boolean))].map((value) => ({ value, label: value }))} openDirection="down" optionsMaxHeight={136} onChange={(value) => setDraft({ ...draft, customFields: { ...draft.customFields, [field.name]: value } })} />
        : <input id={`lead-custom-${index}`} maxLength={2000} value={draft.customFields[field.name] ?? ""} onChange={(e) => setDraft({ ...draft, customFields: { ...draft.customFields, [field.name]: e.target.value } })} />}
    </div>)}
    <div className="live-lead-form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? "Saving…" : submitLabel}</button></div>
  </form>;
}
function localInputDate(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export async function downloadLiveCsv(path: string, body: unknown, filename: string) {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) { const payload = await response.json().catch(() => ({})); throw new Error(payload.error ?? "Export failed."); }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
