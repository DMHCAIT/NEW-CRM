"use client";

import Link from "next/link";
import { Handshake, Mail, Phone } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DealFiltersForm } from "@/components/deal-filters";
import { initials, StageBadge } from "@/components/lead-helpers";
import { apiRequest, errorMessage } from "@/lib/crm-data";
import { dealPageHref, parseDealQuery, type DealFilters } from "@/lib/deal-filters";
import { leadDetailHref } from "@/lib/lead-return";
import { dealPageSize, filterDealSnapshot, type DealWorkspaceData } from "@/lib/deals";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const feeText = (value: number | string | null | undefined) => {
  const amount = Number(value);
  return value === null || value === undefined || !Number.isFinite(amount) ? "Invalid amount" : currency.format(amount);
};

export function DealsWorkspace({ initialData }: { initialData: DealWorkspaceData }) {
  const [data, setData] = useState(initialData);
  const [view, setView] = useState({ filters: initialData.filters, page: initialData.page });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [savingOwner, setSavingOwner] = useState<string | null>(null);
  const currentData = useRef(data);
  const currentView = useRef(view);
  const requestedView = useRef(view);
  const sequence = useRef(0);
  const refreshing = useRef(false);
  currentData.current = data;
  currentView.current = view;

  const update = useCallback(async (filters: DealFilters, page = 1, mode: "push" | "pop" | "refresh" = "push") => {
    const previous = currentData.current;
    const href = dealPageHref(filters, page);
    const fresh = Date.now() - previous.loadedAt < 30000;
    if (mode === "push" && href === dealPageHref(currentView.current.filters, currentView.current.page) && fresh) return;
    const request = ++sequence.current;
    const nextView = { filters, page };
    const changeHistory = mode === "push" || mode === "refresh"
      && href !== dealPageHref(currentView.current.filters, currentView.current.page);
    requestedView.current = nextView;
    const show = () => {
      currentView.current = nextView;
      setView(nextView);
      if (changeHistory && `${window.location.pathname}${window.location.search}` !== href) window.history.pushState(null, "", href);
    };
    setError("");
    if (previous.snapshot) show();
    if (previous.snapshot && fresh && mode !== "refresh") {
      refreshing.current = false;
      setLoading(false);
      return;
    }
    refreshing.current = true;
    setLoading(true);
    try {
      const next = await apiRequest<DealWorkspaceData>(href.replace("/deals", "/api/deals"), {
        maxAgeMs: 30000, forceFresh: mode === "refresh",
      });
      if (request !== sequence.current) return;
      currentData.current = next;
      setData(next);
      show();
    } catch (failure) {
      if (request === sequence.current) setError(errorMessage(failure, "Deals could not be refreshed. Please retry."));
    } finally {
      if (request === sequence.current) { refreshing.current = false; setLoading(false); }
    }
  }, []);

  useEffect(() => {
    sequence.current++;
    refreshing.current = false;
    currentData.current = initialData;
    const selection = { filters: initialData.filters, page: initialData.page };
    currentView.current = selection;
    requestedView.current = selection;
    setData(initialData); setView(selection); setLoading(false); setError("");
  }, [initialData]);
  useEffect(() => {
    const back = () => {
      if (window.location.pathname !== "/deals") return;
      const parsed = parseDealQuery(new URLSearchParams(window.location.search));
      if (!parsed.success) { setError(parsed.error.issues.map(issue => issue.message).join(" ")); return; }
      void update(parsed.data.filters, parsed.data.page, "pop");
    };
    const refresh = () => {
      if (!refreshing.current && document.visibilityState === "visible" && Date.now() - currentData.current.loadedAt >= 30000) {
        const selected = currentView.current;
        void update(selected.filters, selected.page, "refresh");
      }
    };
    const revision = sequence;
    window.addEventListener("popstate", back);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      revision.current++;
      window.removeEventListener("popstate", back);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [update]);

  const { filters, page } = view;
  const result = useMemo(() => data.snapshot
    ? filterDealSnapshot(data.snapshot, data.stages, filters, page, data.today, data.timezone, data.profiles ?? [])
    : data.result, [data, filters, page]);
  const names = new Map(data.stages.map(stage => [stage.id, stage.name]));
  const countStage = (name: string) => result.counts.reduce((sum, count) =>
    sum + (names.get(count.stage_id)?.toLowerCase() === name ? count.total : 0), 0);
  const closedWon = countStage("closed won"), enrolled = countStage("already enrolled");
  const achievedFee = result.summary?.achievedFee ?? 0;
  const performance = result.breakdown ?? [];
  const visible = result.leads.slice(0, dealPageSize);
  const pending = loading && !data.snapshot;
  const ownersById = new Map((data.profiles ?? []).map(profile => [profile.id, profile]));
  const ownerOptions = (data.profiles ?? []).filter(profile =>
    profile.status === "active" && ["counselor", "team_lead", "manager"].includes(profile.role));
  async function changeOwner(leadId: string, ownerId: string) {
    const previous = currentData.current;
    const applyOwner = (next: DealWorkspaceData): DealWorkspaceData => {
      const replace = <T extends { id: string; converted_by_id?: string | null }>(records: T[]) =>
        records.map(record => record.id === leadId ? { ...record, converted_by_id: ownerId } : record);
      return {
        ...next,
        loadedAt: Date.now(),
        snapshot: next.snapshot ? replace(next.snapshot) : null,
        result: { ...next.result, leads: replace(next.result.leads) },
      };
    };
    const optimistic = applyOwner(previous);
    currentData.current = optimistic;
    setData(optimistic);
    setSavingOwner(leadId); setError("");
    try {
      await apiRequest("/api/deals", { method: "PATCH", body: { leadId, ownerId } });
    } catch (failure) {
      if (currentData.current.loadedAt === optimistic.loadedAt) {
        currentData.current = previous;
        setData(previous);
      }
      setError(errorMessage(failure, "Lead owner could not be changed. Please retry."));
    } finally {
      setSavingOwner(null);
    }
  }
  return <>
    <div className="page-heading deals-heading"><div className="deals-title"><span className="deals-symbol"><Handshake size={24} aria-hidden="true" /></span><div><h1>Deals</h1><p>Your converted leads, ready for the next step.</p></div></div></div>
    <section className="panel deals-panel" aria-labelledby="deals-title" aria-busy={pending}><div className="panel-heading"><div><h2 id="deals-title">Converted leads</h2><p>Successful admissions at a glance. Click a lead name to view its record.</p></div>
      <dl className="deals-summary" aria-label="Deal totals">
        <div><dt>Total deals</dt><dd>{(closedWon + enrolled).toLocaleString("en-IN")}</dd></div>
        <div><dt>Closed Won</dt><dd>{closedWon.toLocaleString("en-IN")}</dd></div>
        <div><dt>Already Enrolled</dt><dd>{enrolled.toLocaleString("en-IN")}</dd></div>
        <div><dt>Closed Won achieved value</dt><dd>{currency.format(achievedFee)}</dd></div>
      </dl></div>
      <DealFiltersForm key={dealPageHref(filters)} filters={filters} timezone={data.timezone} today={data.today} pending={pending}
        profiles={data.profiles ?? []} onApply={next => { void update(next); }} />
      {loading && <p className="loading-state" role="status">{data.snapshot ? "Checking the latest deals. Filters remain available." : "Updating deals. Existing results remain visible until loading finishes."}</p>}
      {error && <div className="helper-banner" role="alert">{error} <button type="button" className="text-link"
        onClick={() => {
          const requested = requestedView.current;
          void update(requested.filters, requested.page, "refresh");
        }}>Retry update</button></div>}
      <section className="deals-performance" aria-labelledby="deals-performance-title">
        <div className="deals-performance-heading"><div><span className="deals-performance-eyebrow">HIERARCHY PERFORMANCE</span><h3 id="deals-performance-title">Closed Won achievement</h3><p>Expected closure fees credited to the manager, team and individual lead owner.</p></div><span className="deals-performance-period">Filtered view</span></div>
        <div className="deals-performance-grid">
          {(["manager", "team", "owner"] as const).map(kind => {
            const rows = performance.filter(item => item.kind === kind);
            const label = kind === "owner" ? "Individual" : kind === "team" ? "Team" : "Manager";
            const total = rows.reduce((sum, row) => sum + row.achievedFee, 0);
            const deals = rows.reduce((sum, row) => sum + row.deals, 0);
            return <section className="deals-performance-card" key={kind}>
              <div className="deals-performance-card-heading">
                <div><span className="deals-performance-kind">{label} achievement</span><strong>{currency.format(total)}</strong></div>
                <span className="deals-performance-count">{deals.toLocaleString("en-IN")} won</span>
              </div>
              {rows.length > 0 ? <div className="deals-performance-list"><table><thead><tr><th scope="col">{label}</th><th scope="col">Won</th><th scope="col">Achieved</th></tr></thead><tbody>
                {rows.map((row, index) => <tr key={row.id}>
                  <td><span className="deals-performance-person"><span className="deals-performance-rank">{index + 1}</span><span>{row.name}{kind === "team" ? "'s team" : ""}</span></span></td>
                  <td>{row.deals.toLocaleString("en-IN")}</td><td>{currency.format(row.achievedFee)}</td>
                </tr>)}
              </tbody></table></div> : <p>No {label.toLowerCase()} achievement in this selection.</p>}
            </section>;
          })}
        </div>
      </section>
      <div className="table-wrap"><table className="data-table deals-table"><caption className="sr-only">Converted leads and their credited owner, support owner, contact, course, fee and stage details</caption><thead><tr><th scope="col">Lead</th><th scope="col">Lead owner</th><th scope="col">Support owner</th><th scope="col">Contact details</th><th scope="col">Course</th><th scope="col">Expected closure fee</th><th scope="col">Stage</th></tr></thead>
        <tbody>{visible.map(lead => <tr key={lead.id}>
          <td><Link className="deal-name-link" href={leadDetailHref(lead.id, dealPageHref(filters, page))} prefetch={false}><span className="avatar deal-avatar" aria-hidden="true">{initials(lead.name)}</span><span>{lead.name}</span></Link></td>
          <td>{data.canAssign ? <select className="deal-owner-select" aria-label={`Lead owner for ${lead.name}`} value={lead.converted_by_id ?? ""} disabled={savingOwner !== null}
            onChange={event => { if (event.target.value && event.target.value !== lead.converted_by_id) void changeOwner(lead.id, event.target.value); }}>
            <option value="" disabled>Not recorded</option>
            {lead.converted_by_id && !ownerOptions.some(profile => profile.id === lead.converted_by_id)
              && <option value={lead.converted_by_id}>{ownersById.get(lead.converted_by_id)?.fullName ?? "Former owner"}</option>}
            {ownerOptions.map(profile => <option key={profile.id} value={profile.id}>{profile.fullName}</option>)}
          </select> : <span className="deal-owner-name">{ownersById.get(lead.converted_by_id ?? "")?.fullName ?? (lead.converted_by_id ? "Former owner" : "Not recorded")}</span>}</td>
          <td><span className="deal-owner-name">{ownersById.get(lead.assignee_id ?? "")?.fullName ?? (lead.assignee_id ? "Former owner" : "Unassigned")}</span></td>
          <td><div className="deal-contact"><span><Mail size={13} aria-hidden="true" />{lead.email || "No email provided"}</span><span><Phone size={13} aria-hidden="true" />{lead.phone || "No phone provided"}</span></div></td>
          <td className="deal-course">{lead.course || "No course selected"}</td>
          <td className="deal-fee">{feeText(lead.closure_fee)}</td>
          <td><StageBadge stage={names.get(lead.stage_id) ?? "Unknown stage"} /></td>
        </tr>)}</tbody></table></div>
      {!result.leads.length && <div className="empty-state deals-empty"><Handshake size={32} aria-hidden="true" /><h3>No deals on this page</h3><p>{filters.stage !== "all" || filters.period !== "all" ? "No converted leads match these filters on this page. Try another date range or clear the filters." : "Converted leads appear here when their stage is Closed Won or Already Enrolled."}</p></div>}
      <div className="table-footer workspace-pagination"><span>Page {page} &middot; {visible.length} {visible.length === 1 ? "deal" : "deals"} shown</span><div>
        {page > 1 && <button className="button button-secondary" type="button" disabled={pending} onClick={() => { void update(filters, page - 1); }}>Previous</button>}
        {result.leads.length > dealPageSize && <button className="button button-secondary" type="button" disabled={pending} onClick={() => { void update(filters, page + 1); }}>Next</button>}
      </div></div>
    </section>
  </>;
}
