// Supabase Edge Function "momo-remind": schickt die tägliche Lern-Erinnerung von Momo Japanisch.
// Wird alle 15 Minuten von pg_cron aufgerufen (siehe erinnerungen.sql). Darf ohne Anmeldung laufen:
// sie verschickt nur Erinnerungen, die gerade fällig sind, und jede höchstens einmal am Tag.
// Nötige Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (gibt es schon vom Schuldenbuch).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const APP = "https://trenlean.github.io/japanisch-momo/";

function text(due: number, streak: number) {
  if (streak >= 2 && due > 0) return `${streak} Tage am Stück! ${due} Karten warten, damit die Serie hält.`;
  if (streak >= 2) return `${streak} Tage am Stück! Ein paar Minuten heute, damit die Serie hält.`;
  if (due > 0) return `${due} Karten warten auf dich. Nur ein paar Minuten!`;
  return "Zeit für deine Japanisch-Lektion von heute.";
}

Deno.serve(async () => {
  try {
    const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!pub || !priv) return new Response("VAPID fehlt", { status: 500 });
    webpush.setVapidDetails("mailto:" + (Deno.env.get("SMTP_USER") ?? "no-reply@example.com"), pub, priv);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data, error } = await db.rpc("momo_claim");
    if (error) throw error;
    let sent = 0;
    for (const s of data ?? []) {
      const payload = JSON.stringify({ title: "Momo: Zeit für Japanisch 🌸", body: text(s.due, s.streak), tag: "momo-taeglich", url: APP + "#heute" });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("momo_subs").delete().eq("endpoint", s.endpoint);
      }
    }
    return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(String((e as Error).message ?? e), { status: 500 });
  }
});
