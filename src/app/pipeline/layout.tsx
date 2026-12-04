import "./pipeline.css";
import { Suspense } from "react";
import { SectionLoading } from "@/components/section-loading";

export default function PipelineLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<SectionLoading title="Pipeline" />}>{children}</Suspense>;
}
