import { getAuth, ready } from "@/lib/auth";

async function handle(req: Request) {
  await ready();
  return getAuth().handler(req);
}

export const GET = handle;
export const POST = handle;
