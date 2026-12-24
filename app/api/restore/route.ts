import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { maxBackupSize, readBackup } from "@/lib/backup";

export async function POST(request: Request) {
  if (
    request.headers.get("content-type") !== "application/json" ||
    request.headers.get("x-tasks-restore") !== "confirm"
  )
    return new Response(null, { status: 400 });
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  if (!request.body || Number(request.headers.get("content-length")) > maxBackupSize)
    return new Response(null, { status: 413 });
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    body = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > maxBackupSize) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  let payload;
  try {
    payload = readBackup(JSON.parse(body + decoder.decode()));
  } catch {
    return new Response(null, { status: 422 });
  }
  const { data, error } = await db.rpc("restore_backup", { payload });
  if (error || !data) return new Response(null, { status: 409 });
  revalidatePath("/", "layout");
  return Response.json(data);
}
