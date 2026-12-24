import { es } from "@/lib/i18n/notifications";
import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

let configured = false;

function vapid() {
  if (!configured) {
    const subject = process.env.VAPID_SUBJECT ?? "mailto:admin@example.com";
    const pub = process.env.NEXT_PUBLIC_VAPID_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) throw new Error("missing vapid keys");
    webpush.setVapidDetails(subject, pub, priv);
    configured = true;
  }
}

/** Cliente admin (service role) para el cron. */
export function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  if (!key) throw new Error("missing service role key");
  return createClient(url, key);
}

export type Delivery = {
  id: string;
  lease: string;
  attempts: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string | null;
  reminder: string | null;
  day: string | null;
  total: number | null;
  due: string | null;
};
export async function deliver(job: Delivery): Promise<"sent" | "retry" | "dead" | "gone"> {
  const payload = job.reminder
    ? { kind: "reminder", title: es.push.reminderTitle, body: job.title, url: "/hoy", tag: job.reminder }
    : {
        kind: "overdue",
        count: job.total,
        title: es.push.overdue,
        body: job.total === 1 ? es.push.pendingOne : es.push.pendingMany.replace("{count}", String(job.total ?? 0)),
        url: "/hoy",
        tag: "overdue-" + job.day,
      };
  try {
    vapid();
    const url = new URL(job.endpoint);
    if (
      url.protocol !== "https:" ||
      url.port ||
      !/^(fcm\.googleapis\.com|android\.googleapis\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|web\.push\.apple\.com|notify\.windows\.com))$/.test(
        url.hostname,
      )
    )
      return "dead";
    await webpush.sendNotification(
      { endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
      JSON.stringify(payload),
      { timeout: 5000 },
    );
    return "sent";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    return !status || status === 408 || status === 429 || status >= 500 ? "retry" : "dead";
  }
}
