import { adminHeaders, withAdminApi } from "@/lib/admin-auth";
import { readUserRequest } from "@/lib/admin/user-request";
import {
  changeAdministrator,
  listAdministrators,
} from "@/lib/admin/user-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (request: Request) => {
  const result = await listAdministrators(new URL(request.url).searchParams);
  return Response.json(result, { headers: adminHeaders });
}, "super_admin");

export const PATCH = withAdminApi(async (request: Request) => {
  const body = await readUserRequest(request, ["action", "id", "email"]);
  return Response.json(await changeAdministrator(body), {
    headers: adminHeaders,
  });
}, "super_admin");
