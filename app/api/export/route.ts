import { createClient } from "@/lib/supabase/server";
import { getLang } from "@/lib/i18n/server";
export async function GET() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return new Response(null, { status: 401 });
  const { data, error } = await db.rpc("prepare_export");
  if (error || !data?.parts) return new Response(null, { status: 500 });
  const lang = await getLang();
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      try {
        for (let part = 0; part < data.parts; part++) {
          const { data: row, error } = await db
            .from("export_chunks")
            .select("content")
            .eq("owner_id", user.id)
            .eq("token", data.token)
            .eq("part", part)
            .single();
          if (error || !row?.content) throw new Error("Incomplete snapshot");
          const chunk =
            part === 0
              ? row.content.replace(/^\{/, '{"language":' + JSON.stringify(lang) + ",")
              : row.content;
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      } catch (e) {
        controller.error(e);
      } finally {
        const { error } = await db
          .from("export_chunks")
          .delete()
          .eq("owner_id", user.id)
          .eq("token", data.token);
        if (error) console.warn("export cleanup pending");
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/json",
      "Content-Disposition": 'attachment; filename="tasks-v1.json"',
    },
  });
}
