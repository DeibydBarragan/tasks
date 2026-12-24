import { adminClient, deliver, type Delivery } from "@/lib/push-server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    console.warn("cron rejected");
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const deadline = Date.now() + 45000;
  const report = { sent: 0, retry: 0, gone: 0, dead: 0, expired: 0, maxDelaySeconds: 0 };
  try {
    const db = adminClient();
    const queued = await db.rpc("queue_notifications");
    if (queued.error) throw Error("queue");
    while (Date.now() < deadline) {
      const { data, error } = await db.rpc("claim_notifications", { batch: 20 });
      if (error || !Array.isArray(data)) throw Error("claim");
      if (!data.length) break;
      const outcomes = await Promise.allSettled(
        (data as Delivery[]).map(async (job) => {
          if (job.due)
            report.maxDelaySeconds = Math.max(
              report.maxDelaySeconds,
              Math.floor((Date.now() - Date.parse(job.due)) / 1000),
            );
          let outcome = await deliver(job);
          if (outcome === "retry" && job.attempts >= 5) outcome = "dead";
          const ack = await db.rpc("finish_notification", { job: job.id, ticket: job.lease, outcome });
          if (ack.error) throw Error("ack");
          if (!ack.data) report.expired++;
          else report[outcome]++;
        }),
      );
      if (outcomes.some((r) => r.status === "rejected")) throw Error("delivery");
    }
    console.info("cron completed", report);
    return Response.json(report);
  } catch {
    console.error("cron failed", report);
    return Response.json({ error: "processing failed" }, { status: 500 });
  }
}
