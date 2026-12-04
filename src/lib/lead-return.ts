const PIPELINE_RETURN = "/pipeline?restore=1";

export function leadDetailHref(id: string, returnTo: string) {
  return `/leads/${id}?${new URLSearchParams({ returnTo })}`;
}

export function leadReturnDestination(value: string | null): { href: string; label: string } | null {
  if (!value || value.length > 2048) return null;
  if (value === PIPELINE_RETURN) return { href: value, label: "Back to pipeline" };
  if (!value.startsWith("/deals")) return null;
  const url = new URL(value, "http://crm.local");
  if (url.origin !== "http://crm.local" || url.pathname !== "/deals" || url.hash) return null;
  return { href: `${url.pathname}${url.search}`, label: "Back to deals" };
}

export const pipelineReturnHref = PIPELINE_RETURN;
