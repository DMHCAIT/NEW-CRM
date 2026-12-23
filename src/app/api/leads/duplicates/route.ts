import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/auth";
import { dbError, normalizePhone } from "@/lib/live-leads";

export async function GET(request: Request) {
  try {
    const { supabase } = await requireUser("leads.create");
    const params = new URL(request.url).searchParams;
    const phone = (params.get("phone") ?? "").slice(0, 30);
    const email = (params.get("email") ?? "").trim().slice(0, 254);
    const countryCode = (params.get("countryCode") ?? "").slice(0, 160);
    const normalizedPhone = normalizePhone(phone, countryCode);
    const checkPhone = normalizedPhone.length >= 7 && normalizedPhone.length <= 15 ? normalizedPhone : "";
    const checkEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
    if (!checkPhone && !checkEmail) return NextResponse.json({ matches: [] });
    const { data, error } = await supabase.rpc("find_live_lead_duplicates", { check_phone: checkPhone, check_email: checkEmail, check_country_code: countryCode });
    dbError(error);
    const matches = (data ?? []) as {
      match_field: "phone" | "email"; lead_id: string | null; lead_name: string | null;
      assignee: string; in_bucket: boolean;
    }[];
    const ids = [...new Set(matches.flatMap(match => match.lead_id ? [match.lead_id] : []))];
    if (!ids.length) return NextResponse.json({ matches: [] });
    const { data: active, error: activeError } = await supabase.from("leads")
      .select("id").in("id", ids).eq("is_archived", false).is("merged_into_id", null);
    dbError(activeError);
    const activeIds = new Set((active ?? []).map(row => row.id));
    const unique = new Map<string, typeof matches[number]>();
    for (const match of matches) {
      const eligibleSales = !match.in_bucket && match.assignee.trim().toLowerCase() === "dmhca sales";
      if (!match.lead_id || (!activeIds.has(match.lead_id) && !eligibleSales)) continue;
      if (!unique.has(match.lead_id)) unique.set(match.lead_id, match);
    }
    return NextResponse.json({ matches: [...unique.values()] });
  } catch (error) { return jsonError(error); }
}
