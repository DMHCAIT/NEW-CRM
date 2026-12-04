import { z } from "zod";
import type { PipelineAnalytics } from "@/lib/pipeline-analytics";

const count = z.number().int().nonnegative();
const fee = z.number().finite().nonnegative();
const id = z.guid();

export const pipelineAnalyticsSchema: z.ZodType<Omit<PipelineAnalytics, "role">> = z.object({
  summary: z.object({
    total: count, fee, hotCount: count, hotFee: fee, prospectCount: count, prospectFee: fee,
    otherCount: count, otherFee: fee, noTeamCount: count, noTeamFee: fee, noManagerCount: count, noManagerFee: fee, invalidFeeCount: count,
  }),
  options: z.array(z.object({
    id, name: z.string(), role: z.enum(["manager", "team_lead", "counselor"]),
    managerId: id.nullable(), teamId: id.nullable(),
  })),
  breakdown: z.array(z.object({
    kind: z.enum(["manager", "team", "counselor"]), id, name: z.string(),
    total: count, fee, hotCount: count, prospectCount: count,
    managerId: id.nullable(), teamId: id.nullable(),
  })),
  leads: z.array(z.object({
    id, name: z.string(), stage: z.enum(["Hot", "Prospect"]), fee: fee.nullable(),
    date: z.iso.date().nullable(), owner: z.string().nullable(), team: z.string().nullable(),
  })),
  hasMore: z.boolean(),
});
