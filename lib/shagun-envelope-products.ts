import "server-only";
import type { WebProductRow } from "@/lib/catalog";
import { SHAGUN_WEB_CATEGORY } from "@/lib/catalog-browse-options";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/** Item Category (Web) is a JSONB array of subject IDs on the item master. */
export async function readShagunEnvelopeRows(): Promise<WebProductRow[]> {
  const admin = getSupabaseAdminClient();
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let start = 0; ; start += pageSize) {
    const { data: subjects, error } = await admin
      .from("subjects")
      .select("id")
      .eq("name", SHAGUN_WEB_CATEGORY)
      .order("id")
      .range(start, start + pageSize - 1)
      .returns<{ id: string }[]>();
    if (error) throw new Error(`Web category unavailable: ${error.message}`);

    for (const subject of subjects ?? []) {
      for (let offset = 0; ; offset += pageSize) {
        const { data: items, error } = await admin
          .from("items")
          .select("id")
          .eq("is_active", true)
          .eq("show_on_website", true)
          .contains("web_category_ids", JSON.stringify([subject.id]))
          .order("id")
          .range(offset, offset + pageSize - 1)
          .returns<{ id: string }[]>();
        if (error)
          throw new Error(`Web category unavailable: ${error.message}`);
        for (const item of items ?? []) ids.add(item.id);
        if ((items?.length ?? 0) < pageSize) break;
      }
    }
    if ((subjects?.length ?? 0) < pageSize) break;
  }

  // Only the public catalogue can supply product content. An empty category
  // must stay empty even when ordinary envelope categories have products.
  const rows: WebProductRow[] = [];
  const itemIds = [...ids];
  for (let offset = 0; offset < itemIds.length; offset += 100) {
    const { data, error } = await getSupabaseServerClient()
      .from("v_web_products")
      .select("*")
      .in("id", itemIds.slice(offset, offset + 100))
      .returns<WebProductRow[]>();
    if (error)
      throw new Error(`Product catalogue unavailable: ${error.message}`);
    rows.push(...(data ?? []));
  }
  return rows;
}
