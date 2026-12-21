import "server-only";
import { FulfillmentAdminError } from "@/lib/admin-auth";

export async function readUserRequest(request: Request, fields: string[]) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw new FulfillmentAdminError(
      "INVALID_ORIGIN",
      "Open Admin Users on this website.",
      403,
    );
  }
  const invalid = () =>
    new FulfillmentAdminError(
      "INVALID_INPUT",
      "Send valid account details.",
      400,
    );
  const limit = 2048;
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
      "application/json" ||
    Number(request.headers.get("content-length")) > limit
  )
    throw invalid();
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  try {
    let length = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== fields.length ||
      !fields.every((field) => Object.hasOwn(body, field))
    )
      throw invalid();
    return body as Record<string, unknown>;
  } catch {
    throw invalid();
  } finally {
    reader.releaseLock();
  }
}
