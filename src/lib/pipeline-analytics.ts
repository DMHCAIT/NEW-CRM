export type PipelineAnalytics = {
  role: string;
  summary: {
    total: number; fee: number; hotCount: number; hotFee: number; prospectCount: number; prospectFee: number;
    otherCount: number; otherFee: number; noTeamCount: number; noTeamFee: number; noManagerCount: number; noManagerFee: number; invalidFeeCount: number;
  };
  options: { id: string; name: string; role: "manager" | "team_lead" | "counselor"; managerId: string | null; teamId: string | null }[];
  breakdown: {
    kind: "manager" | "team" | "counselor"; id: string; name: string; total: number; fee: number;
    hotCount: number; prospectCount: number; managerId: string | null; teamId: string | null;
  }[];
  leads: { id: string; name: string; stage: "Hot" | "Prospect"; fee: number | null; date: string | null; owner: string | null; team: string | null }[];
  hasMore: boolean;
};

export function uniquePipelineOptions(options: PipelineAnalytics["options"]): PipelineAnalytics["options"] {
  return Array.from(new Map(options.map(item => [item.id, item])).values());
}

export function pipelineAnalyticsPath(start: string, end: string, manager = "", team = "", counselor = "", search = "", offset = 0) {
  const params = new URLSearchParams({ start, end, manager, team, counselor, search, offset: String(offset) });
  return `/api/pipeline?${params}`;
}
