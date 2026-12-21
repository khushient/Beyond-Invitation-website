import { adminHeaders, withAdminApi } from "@/lib/admin-auth";
import { readUserRequest } from "@/lib/admin/user-request";
import { findAccount } from "@/lib/admin/user-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withAdminApi(async (request: Request) => {
  const { email } = await readUserRequest(request, ["email"]);
  return Response.json(await findAccount(email), { headers: adminHeaders });
}, "super_admin");
