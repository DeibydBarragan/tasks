import { NextResponse } from "next/server";
import { getFocusRange } from "@/actions/focus";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from") ?? new Date(0).toISOString();
  const to = searchParams.get("to") ?? new Date().toISOString();
  if(!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||Date.parse(from)>=Date.parse(to))return NextResponse.json({error:"Invalid period"},{status:400});
  const sessions = await getFocusRange(from, to);
  return NextResponse.json({ sessions });
}
