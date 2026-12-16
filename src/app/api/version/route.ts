import { connection } from "next/server";

/** The version of the app on the server, so an open app can tell a new one is out (BUG-009). */
export async function GET() {
  await connection();
  return Response.json({ version: process.env.KB_BUILD ?? "dev" }, { headers: { "Cache-Control": "no-store" } });
}
