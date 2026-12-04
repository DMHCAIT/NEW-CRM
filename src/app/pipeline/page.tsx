"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GitBranch, List, Search, X } from "lucide-react";
import { SearchableDropdown } from "@/components/searchable-dropdown";
import { PipelineAnalyticsDashboard } from "@/components/pipeline-analytics";
import { StageBadge } from "@/components/lead-helpers";
import { usePipelineReturnState, type PipelineReturnState } from "@/components/lead-filter-state";
import { apiRequest, subscribeApiWrites } from "@/lib/crm-data";
import { leadDetailHref, pipelineReturnHref } from "@/lib/lead-return";
import { emptyFilter, leadQueryPath, useDebouncedValue, useLiveLeadData, type LiveLeadData } from "@/lib/live-leads-client";
import type { LeadCursor, LeadPage } from "@/lib/server/lead-query";

type PipelineData = Pick<LiveLeadData, "leads" | "stages" | "profiles" | "user"> & LeadPage;
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });

function PipelineCount({ path, pending }: { path: string; pending: boolean }) {
  const { data, loading, refreshing, error, reload } = useLiveLeadData<LeadPage>(path);
  useEffect(() => subscribeApiWrites(() => { void reload().catch(() => {}); }, "completed"), [reload]);
  const counting = pending || loading || refreshing;
  const total = !counting && !error && typeof data?.total === "number" && Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : undefined;
  const countError = error || (!counting && data && total === undefined ? "Invalid count response." : "");
  return <>
    <span className="pipeline-record-count" aria-label="Total matching leads" aria-busy={counting}>
      {total === undefined ? (countError && !counting ? "Count unavailable" : "Counting...") : `${total.toLocaleString()} total`}
    </span>
    {countError && !counting && <span role="alert">Could not count matching leads: {countError} <button className="text-link" onClick={() => void reload().catch(() => {})}>Retry count</button></span>}
  </>;
}

export default function PipelinePage() {
  const searchParams = useSearchParams();
  const pipelineState = usePipelineReturnState();
  const [restored, setRestored] = useState(() => searchParams.get("restore") === "1" ? pipelineState?.current ?? null : null);
  const [view, setView] = useState<"analytics" | "table">(() => restored?.view ?? "analytics");
  return <div className="pipeline-workspace">
    <nav className="pipeline-view-switch" aria-label="Pipeline view">
      <button className={`button ${view === "analytics" ? "button-primary" : "button-secondary"}`} aria-pressed={view === "analytics"} onClick={() => { if (view !== "analytics") setRestored(null); setView("analytics"); }}>Analytics</button>
      <button className={`button ${view === "table" ? "button-primary" : "button-secondary"}`} aria-pressed={view === "table"} onClick={() => { if (view !== "table") setRestored(null); setView("table"); }}>Stage list</button>
    </nav>
    {view === "analytics" ? <PipelineAnalyticsDashboard initialState={restored?.view === "analytics" ? restored : undefined} /> : <PipelineTable initialState={restored?.view === "table" ? restored : undefined} />}
  </div>;
}

function PipelineTable({ initialState }: { initialState?: Extract<PipelineReturnState, { view: "table" }> }) {
  const pipelineState = usePipelineReturnState();
  const [query, setQuery] = useState(initialState?.query ?? "");
  const [mine, setMine] = useState(initialState?.mine ?? false);
  const [busy, setBusy] = useState(false);
  const [owners, setOwners] = useState<string[]>(initialState?.owners ?? []);
  const [stageFilter, setStageFilter] = useState(initialState?.stage ?? "");
  const [sort, setSort] = useState(initialState?.sort ?? "newest");
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(initialState?.page ?? 0);
  const [cursors, setCursors] = useState<(LeadCursor | null)[]>(initialState?.cursors ?? [null]);
  const search = useDebouncedValue(query);
  const filter = { ...emptyFilter(), query: search, quickView: mine ? "My Leads" : "All accessible leads" };
  const path = `${leadQueryPath(filter, { view: "pipeline", owners, stage: stageFilter, sort, cursor: cursors[page] })}&layout=table`;
  const countPath = `${leadQueryPath(filter, { view: "pipeline", owners, stage: stageFilter, count: true })}&layout=table`;
  const { data, error, loading, reload, setError } = useLiveLeadData<PipelineData>(path);
  const movePending = useRef(false);
  const canEdit = data?.user.permissions.includes("leads.edit");
  const updating = loading || query !== search;

  function resetPage() { setPage(0); setCursors([null]); }
  async function move(id: string, stageId: string) {
    const lead = data?.leads.find(item => item.id === id);
    if (!canEdit || updating || movePending.current || !lead || lead.stageId === stageId) return;
    if (!data?.stages.some(stage => stage.id === stageId)) {
      setError("This stage is no longer available. Reload the pipeline and try again.");
      return;
    }
    movePending.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      await apiRequest(`/api/leads/${id}`, { method: "PATCH", body: { stageId } });
      await reload();
      setNotice(`${lead.name} moved to ${data.stages.find(stage => stage.id === stageId)?.name}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not change stage."); }
    finally { movePending.current = false; setBusy(false); }
  }

  if (!data) return <section className="panel"><h1>Pipeline</h1>{loading ? <p role="status">Loading pipeline leads…</p> : <><p role="alert">{error}</p><button className="button button-secondary" onClick={() => void reload().catch(() => {})}>Retry</button></>}</section>;
  const eligibleStages = data.stages.filter(stage => ["hot", "prospect"].includes(stage.name.trim().toLowerCase()));
  const filtersActive = Boolean(query || mine || owners.length || stageFilter);
  return <div className="pipeline-workspace">
    <header className="page-heading pipeline-heading">
      <div className="pipeline-heading-copy"><span className="pipeline-module-icon"><GitBranch size={22} aria-hidden="true" /></span><div><h1>Pipeline leads</h1><p>Hot and Prospect leads in one list</p></div></div>
      <div className="heading-actions">{data.user.permissions.includes("leads.view") && <Link className="button button-secondary" href="/leads"><List size={15} aria-hidden="true" />Manage leads</Link>}</div>
    </header>
    {error && <p className="helper-banner" role="alert">{error}</p>}
    {notice && <p className="helper-banner" role="status">{notice}</p>}
    <section className="panel pipeline-panel" aria-label="Pipeline stage list" aria-busy={busy || updating}>
      <div className="pipeline-view-bar"><div><GitBranch size={16} aria-hidden="true" /><h2>Hot &amp; Prospect leads</h2><PipelineCount key={countPath} path={countPath} pending={query !== search} /></div><span className="pipeline-group-label">Page {page + 1}</span></div>
      <div className="pipeline-controls">
        <label className="pipeline-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search pipeline" placeholder="Search leads" value={query} onChange={event => { setQuery(event.target.value); resetPage(); }} /></label>
        <div className="pipeline-filter"><SearchableDropdown multiple showMissingValues ariaLabel="Filter by owner" placeholder="All owners" value={owners} onChange={value => { setOwners(value); resetPage(); }} options={[{ value: "__unassigned", label: "Unassigned" }, ...data.profiles.map(profile => ({ value: profile.id, label: profile.fullName }))]} /></div>
        <div className="pipeline-filter"><SearchableDropdown ariaLabel="Filter by stage" placeholder="Hot and Prospect" value={stageFilter} onChange={value => { setStageFilter(value); resetPage(); }} options={[{ value: "", label: "Hot and Prospect" }, ...eligibleStages.map(stage => ({ value: stage.id, label: stage.name }))]} /></div>
        <div className="pipeline-sort"><SearchableDropdown ariaLabel="Sort pipeline" placeholder="Sort leads" value={sort} onChange={value => { setSort(value); resetPage(); }} options={[{ value: "newest", label: "Newest first" }, { value: "followUp", label: "Next follow-up" }, { value: "name", label: "Lead name" }]} /></div>
        <label className="pipeline-mine"><input type="checkbox" checked={mine} onChange={event => { setMine(event.target.checked); resetPage(); }} />My leads only</label>
        {filtersActive && <button className="button button-quiet button-small" onClick={() => { setQuery(""); setMine(false); setOwners([]); setStageFilter(""); resetPage(); }}><X size={13} aria-hidden="true" />Clear filters</button>}
      </div>
      {updating && <p className="pipeline-filter-empty" role="status">Updating pipeline leads…</p>}
      <div className="table-wrap">
        <table className="data-table pipeline-leads-table" aria-label="Hot and Prospect pipeline leads">
          <thead><tr><th>Lead name</th><th>Stage</th><th>Lead owner</th><th>Expected closure fee</th><th>Expected closure date</th><th>Next follow-up</th>{canEdit && <th>Change stage</th>}</tr></thead>
          <tbody>{data.leads.map(lead => <tr key={lead.id}>
            <td><Link className="pipeline-lead-name" href={leadDetailHref(lead.id, pipelineReturnHref)} prefetch={false} onClick={() => {
              if (pipelineState) pipelineState.current = { view: "table", query, mine, owners, stage: stageFilter, sort, page, cursors };
            }}>{lead.name}</Link><span className="pipeline-lead-detail">{lead.phone || "No phone"}{lead.course ? ` · ${lead.course}` : ""}</span></td>
            <td><StageBadge stage={lead.stage} /></td>
            <td>{lead.assignee || "Unassigned"}</td>
            <td>{Number.isFinite(lead.closureFee) ? currency.format(lead.closureFee) : "Invalid amount"}</td>
            <td>{lead.expectedClosureDate || "—"}</td>
            <td>{lead.followUp || "—"}</td>
            {canEdit && <td className="pipeline-stage-action"><SearchableDropdown ariaLabel={`Stage for ${lead.name}`} placeholder="Change stage" disabled={busy || updating} value={lead.stageId ?? ""} onChange={value => void move(lead.id, value)} options={data.stages.map(stage => ({ value: stage.id, label: stage.name }))} /></td>}
          </tr>)}</tbody>
        </table>
      </div>
      {!data.leads.length && !updating && <p className="pipeline-filter-empty" role="status">No Hot or Prospect leads match your filters.</p>}
      <footer className="pipeline-footer"><span>{data.leads.length} leads on this page{data.hasMore ? " · More available" : ""}</span><div className="heading-actions">
        <button className="button button-secondary button-small" disabled={page === 0 || busy || updating} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button className="button button-secondary button-small" disabled={!data.hasMore || !data.nextCursor || busy || updating} onClick={() => {
          if (!data.nextCursor) return;
          setCursors([...cursors.slice(0, page + 1), data.nextCursor]); setPage(page + 1);
        }}>Next</button>
      </div></footer>
    </section>
  </div>;
}
