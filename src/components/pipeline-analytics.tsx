"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, CircleDollarSign, Flame, RefreshCw, Target, Users } from "lucide-react";
import { apiRequest, subscribeApiWrites } from "@/lib/crm-data";
import { usePipelineReturnState, type PipelineReturnState } from "@/components/lead-filter-state";
import { leadDetailHref, pipelineReturnHref } from "@/lib/lead-return";
import { uniquePipelineOptions, pipelineAnalyticsPath, type PipelineAnalytics } from "@/lib/pipeline-analytics";
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (value: number) => currency.format(value);

export function PipelineAnalyticsDashboard({ initialState }: { initialState?: Extract<PipelineReturnState, { view: "analytics" }> } = {}) {
  const pipelineState = usePipelineReturnState();
  const [manager, setManager] = useState(initialState?.manager ?? "");
  const [team, setTeam] = useState(initialState?.team ?? "");
  const [counselor, setCounselor] = useState(initialState?.counselor ?? "");
  const [search, setSearch] = useState(initialState?.search ?? "");
  const [offset, setOffset] = useState(initialState?.offset ?? 0);
  const [response, setResponse] = useState<{ path: string; revision: number; data: PipelineAnalytics } | null>(null);
  const [failure, setFailure] = useState<{ path: string; revision: number; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const path = pipelineAnalyticsPath("", "", manager, team, counselor, search, offset);
  const data = response?.path === path && response.revision === revision ? response.data : null;
  const error = failure?.path === path && failure.revision === revision ? failure.message : "";
  const options = response?.data.options ?? [];
  const role = response?.data.role;

  useEffect(() => {
    let active = true;
    setFailure(null);
    void apiRequest<PipelineAnalytics>(path, { maxAgeMs: revision === 0 ? 30000 : 0, usePrefetched: revision === 0 }).then(result => {
      if (active) setResponse({ path, revision, data: result });
    }).catch(reason => {
      if (active) {
        setResponse(null);
        setFailure({ path, revision, message: reason instanceof Error ? reason.message : "Could not load pipeline analytics." });
      }
    });
    return () => { active = false; };
  }, [path, revision]);
  useEffect(() => subscribeApiWrites(() => setRevision(value => value + 1), "completed"), []);

  function chooseManager(value: string) { setManager(value); setTeam(""); setCounselor(""); setOffset(0); }
  function chooseTeam(value: string) { setTeam(value); setCounselor(""); setOffset(0); }
  function chooseCounselor(value: string) { setCounselor(value); setOffset(0); }
  const managers = uniquePipelineOptions(options.filter(item => item.role === "manager"));
  const teams = uniquePipelineOptions(options.filter(item => item.role === "team_lead" && (!manager || item.managerId === manager)));
  const owners = uniquePipelineOptions(options.filter(item =>
    (!manager || item.managerId === manager) && (!team || item.teamId === team)));
  const stageShare = (count: number) => data && data.summary.total > 0 ? (count / data.summary.total) * 100 : 0;

  return <div className="pipeline-analytics">
    <header className="page-heading pipeline-analytics-heading"><div className="pipeline-analytics-title"><span className="pipeline-analytics-title-icon"><BarChart3 size={22} aria-hidden="true" /></span><div><h1>Pipeline analytics</h1><p>Expected closure fees for Hot and Prospect leads</p></div></div><button className="button button-secondary pipeline-analytics-refresh" onClick={() => setRevision(value => value + 1)}><RefreshCw size={15} aria-hidden="true" /> Refresh</button></header>
    <section className="panel pipeline-analytics-filters" aria-label="Pipeline analytics filters">
      {(role === "admin" || role === "super_admin") && <label>Manager<select value={manager} onChange={event => chooseManager(event.target.value)}>
        <option value="">All managers</option>{managers.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></label>}
      {(role === "manager" || role === "admin" || role === "super_admin") && <label>Team / Team Lead<select value={team} onChange={event => chooseTeam(event.target.value)}>
        <option value="">All teams</option>{teams.map(item => <option value={item.id} key={item.id}>{item.name}&apos;s team</option>)}
      </select></label>}
      {role && role !== "counselor" && <label>Lead owner<select value={counselor} onChange={event => chooseCounselor(event.target.value)}>
        <option value="">All owners</option>{owners.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select></label>}
      <label>Search<input type="search" maxLength={200} value={search} placeholder="Lead name, ID, or owner" onChange={event => { setSearch(event.target.value); setOffset(0); }} /></label>
    </section>
    {!data && !error && <p className="helper-banner" role="status">Loading pipeline analytics…</p>}
    {error && <p className="helper-banner" role="alert">{error} <button className="button button-secondary button-small" onClick={() => setRevision(value => value + 1)}>Retry</button></p>}
    {data && <>
      <p className="pipeline-analytics-range pipeline-analytics-period">All current Hot and Prospect leads, regardless of expected closure date.</p>
      <div className="pipeline-analytics-metrics" aria-label="Pipeline summary">
        <div className="pipeline-analytics-metric"><span className="pipeline-metric-icon pipeline-metric-blue"><Users size={19} aria-hidden="true" /></span><span className="pipeline-metric-label">Total pipeline leads</span><strong>{data.summary.total.toLocaleString("en-IN")}</strong><small>Across selected filters</small></div>
        <div className="pipeline-analytics-metric pipeline-metric-primary"><span className="pipeline-metric-icon"><CircleDollarSign size={19} aria-hidden="true" /></span><span className="pipeline-metric-label">Expected closure fee</span><strong>{money(data.summary.fee)}</strong><small>Combined pipeline value</small></div>
        <div className="pipeline-analytics-metric"><span className="pipeline-metric-icon pipeline-metric-hot"><Flame size={19} aria-hidden="true" /></span><span className="pipeline-metric-label">Hot leads · {data.summary.hotCount.toLocaleString("en-IN")}</span><strong>{money(data.summary.hotFee)}</strong><small>Expected closure fee</small></div>
        <div className="pipeline-analytics-metric"><span className="pipeline-metric-icon pipeline-metric-prospect"><Target size={19} aria-hidden="true" /></span><span className="pipeline-metric-label">Prospect leads · {data.summary.prospectCount.toLocaleString("en-IN")}</span><strong>{money(data.summary.prospectFee)}</strong><small>Expected closure fee</small></div>
      </div>
      <section className="panel pipeline-stage-insight" aria-labelledby="pipeline-stage-insight-title">
        <div className="pipeline-insight-heading"><div><span className="pipeline-eyebrow">PIPELINE COMPOSITION</span><h2 id="pipeline-stage-insight-title">Lead stage distribution</h2><p>Share of leads and expected fees in this selection</p></div><span className="pipeline-insight-total">{data.summary.total.toLocaleString("en-IN")} leads</span></div>
        {data.summary.total === 0 ? <p className="pipeline-insight-empty">No eligible leads in this selection.</p> : <div className="pipeline-stage-chart">
          {([{ label: "Hot", count: data.summary.hotCount, fee: data.summary.hotFee, className: "hot" }, { label: "Prospect", count: data.summary.prospectCount, fee: data.summary.prospectFee, className: "prospect" }] as const).map(stage => <div className="pipeline-stage-chart-row" key={stage.label}>
            <div className="pipeline-stage-chart-label"><span><i className={`pipeline-stage-dot ${stage.className}`} aria-hidden="true" />{stage.label}</span><strong>{stage.count.toLocaleString("en-IN")} leads · {stageShare(stage.count).toFixed(1)}%</strong></div>
            <div className="pipeline-stage-track" aria-hidden="true"><div className={`pipeline-stage-fill ${stage.className}`} style={{ width: `${stageShare(stage.count)}%` }} /></div>
            <span className="pipeline-stage-fee">{money(stage.fee)} expected fee</span>
          </div>)}
        </div>}
      </section>
      {data.summary.invalidFeeCount > 0 && <p className="pipeline-analytics-range pipeline-analytics-notice" role="status">{data.summary.invalidFeeCount.toLocaleString("en-IN")} leads have an invalid or missing expected fee. They are counted, but their fees are excluded from totals.</p>}
      {role !== "counselor" && data.summary.noTeamCount > 0 && <p className="pipeline-analytics-range">Owners without a team lead: {data.summary.noTeamCount.toLocaleString("en-IN")} leads · {money(data.summary.noTeamFee)}. These are included in the overall total and owner breakdown but not team totals.</p>}
      {(role === "admin" || role === "super_admin") && data.summary.noManagerCount > 0 && <p className="pipeline-analytics-range">Owners without a manager: {data.summary.noManagerCount.toLocaleString("en-IN")} leads · {money(data.summary.noManagerFee)}. These are included in the overall total but not manager totals.</p>}
      {(["manager", "team", "counselor"] as const).map(kind => {
        if (role === "counselor" || (kind === "manager" && (team || (role !== "admin" && role !== "super_admin")))
          || (kind === "team" && role === "team_lead")) return null;
        const groups = data.breakdown.filter(item => item.kind === kind);
        const label = kind === "team" ? "Team" : kind === "manager" ? "Manager" : "Owner";
        const maxLeads = groups.reduce((max, group) => Math.max(max, group.total), 0);
        return <section className="panel pipeline-analytics-table" key={kind}>
          <div className="panel-heading"><div><span className="pipeline-eyebrow">PERFORMANCE BREAKDOWN</span><h2>{label}-wise breakdown</h2><p>Select a name to filter the pipeline</p></div><span className="pipeline-breakdown-count">{groups.length.toLocaleString("en-IN")} {groups.length === 1 ? "group" : "groups"}</span></div>
          <div className="table-wrap"><table><thead><tr><th>{label}</th>{kind === "team" && <th>Team lead</th>}<th>Total leads</th><th>Hot</th><th>Prospect</th><th>Expected fee</th></tr></thead>
            <tbody>{groups.map(group => <tr key={group.id}><td><button className="pipeline-drilldown" onClick={() => {
              if (kind === "manager") chooseManager(group.id);
              else if (kind === "team") chooseTeam(group.id);
              else chooseCounselor(group.id);
            }}><span className="pipeline-person-avatar" aria-hidden="true">{group.name.trim().slice(0, 1).toUpperCase()}</span><span>{group.name}{kind === "team" ? "'s team" : ""}</span></button></td>{kind === "team" && <td>{group.name}</td>}<td><span className="pipeline-breakdown-value">{group.total.toLocaleString("en-IN")}</span><span className="pipeline-breakdown-track" aria-hidden="true"><span style={{ width: `${maxLeads > 0 ? group.total / maxLeads * 100 : 0}%` }} /></span></td><td><span className="pipeline-count-pill hot">{group.hotCount.toLocaleString("en-IN")}</span></td><td><span className="pipeline-count-pill prospect">{group.prospectCount.toLocaleString("en-IN")}</span></td><td className="pipeline-fee-cell">{money(group.fee)}</td></tr>)}</tbody>
          </table></div>
          {!groups.length && <p className="empty-state">No {label.toLowerCase()}s in this selection.</p>}
        </section>;
      })}
      <section className="panel pipeline-analytics-table">
        <div className="panel-heading"><div><span className="pipeline-eyebrow">LEAD DETAILS</span><h2>Pipeline leads</h2><p>Explore the leads behind your pipeline</p></div></div>
        <div className="table-wrap"><table><thead><tr><th>Lead name</th><th>Lead ID</th><th>Counselor / owner</th>{role !== "counselor" && <th>Team</th>}<th>Stage</th><th>Expected closure fee</th><th>Expected closure date</th></tr></thead>
          <tbody>{data.leads.map(lead => <tr key={lead.id}><td><Link href={leadDetailHref(lead.id, pipelineReturnHref)} prefetch={false} onClick={() => {
            if (pipelineState) pipelineState.current = { view: "analytics", manager, team, counselor, search, offset };
          }}>{lead.name}</Link></td><td>{lead.id}</td><td>{lead.owner ?? "Unassigned"}</td>{role !== "counselor" && <td>{lead.team ? `${lead.team}'s team` : "—"}</td>}<td>{lead.stage}</td><td>{lead.fee === null ? "Invalid amount" : money(lead.fee)}</td><td>{lead.date ?? "—"}</td></tr>)}</tbody>
        </table></div>
        {!data.leads.length && <p className="empty-state">No eligible leads match this selection.</p>}
        <div className="pipeline-analytics-pagination"><button className="button button-secondary button-small" disabled={offset === 0} onClick={() => setOffset(value => Math.max(0, value - 50))}>Previous</button><span>Page {offset / 50 + 1}</span><button className="button button-secondary button-small" disabled={!data.hasMore} onClick={() => setOffset(value => value + 50)}>Next</button></div>
      </section>
    </>}
  </div>;
}
