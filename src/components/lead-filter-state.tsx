"use client";

import { createContext, useContext, useRef, type ReactNode } from "react";
import type { SavedLeadFilter } from "@/lib/lead-filters";
import type { LeadCursor } from "@/lib/server/lead-query";

const LeadFilterStateContext = createContext<Map<string, SavedLeadFilter> | null>(null);
type LeadNavigation = { filter: SavedLeadFilter; dashboard: boolean };
const LeadNavigationContext = createContext<{ current: LeadNavigation | null } | null>(null);
export type PipelineReturnState =
  | { view: "table"; query: string; mine: boolean; owners: string[]; stage: string; sort: string; page: number; cursors: (LeadCursor | null)[] }
  | { view: "analytics"; manager: string; team: string; counselor: string; search: string; offset: number };
const PipelineReturnContext = createContext<{ current: PipelineReturnState | null } | null>(null);

export function LeadFilterStateProvider({ children }: { children: ReactNode }) {
  const filters = useRef(new Map<string, SavedLeadFilter>());
  const navigation = useRef<LeadNavigation | null>(null);
  const pipeline = useRef<PipelineReturnState | null>(null);
  return <LeadFilterStateContext.Provider value={filters.current}><LeadNavigationContext.Provider value={navigation}><PipelineReturnContext.Provider value={pipeline}>{children}</PipelineReturnContext.Provider></LeadNavigationContext.Provider></LeadFilterStateContext.Provider>;
}

export function useLeadFilterState() {
  return useContext(LeadFilterStateContext);
}

export function useLeadNavigation() {
  return useContext(LeadNavigationContext);
}

export function usePipelineReturnState() {
  return useContext(PipelineReturnContext);
}
