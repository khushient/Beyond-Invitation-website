import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

type ProductUpload = {
  url: string;
  owner: string;
  field: "slug" | "id";
};

// Imports are filed by design number. Dashboard uploads are filed by item ID.
// Keep the storage order, including when a later import reuses an older URL.
export async function* recentProductPhotoBatches() {
  const bucket = getSupabaseAdminClient().storage.from("item_images");
  let cursor: string | undefined;
  do {
    const { data, error } = await bucket.listV2({
      sortBy: { column: "created_at", order: "desc" },
      with_delimiter: false,
      limit: 640,
      cursor,
    });
    if (error) throw new Error(`Product uploads unavailable: ${error.message}`);

    const uploads: ProductUpload[] = [];
    const owners = new Set<string>();
    for (const file of data.objects) {
      const key = file.key ?? file.name;
      if (
        file.metadata?.mimetype &&
        !file.metadata.mimetype.startsWith("image/")
      )
        continue;
      if (!/\.(?:jpe?g|png|webp|avif|gif|bmp|tiff?|svg)$/i.test(key)) continue;

      const parts = key.split("/");
      let field: ProductUpload["field"];
      let owner: string;
      if (parts[0] === "gallery" && parts.length === 3) {
        // Same normalization as the public product views.
        field = "slug";
        owner = parts[1]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      } else if (parts[0] === "dashboard" && parts.length === 4) {
        field = "id";
        owner = parts[2];
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner))
          continue;
      } else {
        continue;
      }
      if (!owner) continue;
      owners.add(owner);
      uploads.push({
        field,
        owner,
        url: bucket.getPublicUrl(key).data.publicUrl,
      });
      // Bound the size of the catalogue's IN queries, even for single-photo items.
      if (owners.size === 80) {
        yield uploads.splice(0);
        owners.clear();
      }
    }
    if (uploads.length) yield uploads;
    if (!data.hasNext) return;
    if (!data.nextCursor || data.nextCursor === cursor)
      throw new Error("Product uploads returned an invalid cursor.");
    cursor = data.nextCursor;
  } while (cursor);
}
