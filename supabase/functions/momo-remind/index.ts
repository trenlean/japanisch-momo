// Supabase Edge Function "momo-remind": schickt die automatischen Lern-Erinnerungen von Momo Japanisch.
// Wird alle 10 Minuten von pg_cron aufgerufen (siehe erinnerungen.sql). Darf ohne Anmeldung laufen:
// sie verschickt nur Erinnerungen, die gerade fällig sind; welche das sind, entscheidet momo_claim().
// Nötige Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (gibt es schon vom Schuldenbuch).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const APP = "https://trenlean.github.io/japanisch-momo/";
type Row = { endpoint: string; p256dh: string; auth: string; due: number; streak: number; hr: number; gap: number };
type Msg = [title: string, body: string];

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const karten = (n: number) => (n === 1 ? "1 Karte" : `${n} Karten`);

function message(r: Row): Msg {
  const { due, streak, hr, gap } = r;
  const D = karten(due);
  const has = due > 0, s = streak >= 2;
  let list: (Msg | false)[];
  if (gap >= 3) {
    list = [
      ["Momo vermisst dich 🥺", `Schon ${gap} Tage kein Japanisch … Komm zurück, Momo wartet!`],
      has && ["Deine Karten stauben ein", `${D} warten schon auf dich. Jeder Tag Pause lässt mehr verblassen.`],
      ["Nicht aufgeben! 🌸", "Ein kleiner Schritt heute zählt mehr als ein großer irgendwann."],
      has && ["Dein Fortschritt verfällt", `${D} rutschen gerade aus deinem Gedächtnis. Hol sie dir zurück!`],
      ["Momo hat Tee gekocht 🍵", "Er wird kalt … Fünf Minuten Japanisch?"],
    ];
  } else if (hr < 11) {
    list = [
      ["おはよう！☀️", "Guten Morgen! Momo ist bereit für deine Japanisch-Runde."],
      has && ["Guten Morgen!", `${D} warten heute auf dich. Am besten gleich zum Kaffee.`],
      ["Neuer Tag, neue Kanji 🌸", "Fang den Tag mit fünf Minuten Japanisch an."],
      s && [`🔥 ${streak} Tage am Stück`, "Mach heute Tag " + (streak + 1) + " daraus!"],
    ];
  } else if (hr < 16) {
    list = [
      ["Mittagspause? 🍙", "Perfekt für ein paar Vokabeln mit Momo."],
      has && ["Wörter warten auf dich", `${D} sind heute dran. Sie werden nicht jünger!`],
      ["Momo hat heute noch nichts von dir gehört …", "Nur ein paar Minuten? 🥺"],
      ["Kurz Zeit?", "Fünf Minuten Japanisch passen in jede Pause."],
    ];
  } else if (hr < 21) {
    list = [
      ["Du solltest lernen 📚", "Heute noch kein Japanisch. Momo wartet auf dich!"],
      has && ["Dein Gedächtnis vergisst gerade", `${D} sind fällig. Wiederhole sie, bevor sie verblassen.`],
      ["Tagesziel noch offen", "Nur 5 Minuten, dann hast du es für heute geschafft."],
      s && [`🔥 Deine Serie: ${streak} Tage`, "Lass sie heute nicht abreißen!"],
      ["Momo schaut traurig 🥺", "Sie hat heute noch keine Karte mit dir gelernt."],
    ];
  } else {
    list = [
      s ? [`🔥 ${streak} Tage in Gefahr!`, "Deine Serie endet heute Nacht. Schnell noch ein paar Karten!"]
        : ["Letzte Chance für heute", "Ein paar Karten vor dem Schlafen, Momo glaubt an dich!"],
      has && ["Dein Fortschritt verfällt", `${D} warten noch. Ein paar Minuten reichen.`],
      ["Gute-Nacht-Lernen 🌙", "Vor dem Schlafen merkst du dir Wörter besonders gut."],
    ];
  }
  return pick(list.filter(Boolean) as Msg[]);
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
    for (const r of (data ?? []) as Row[]) {
      const [title, body] = message(r);
      const payload = JSON.stringify({ title, body, tag: "momo-erinnerung", url: APP + "#heute" });
      try {
        await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, { TTL: 3 * 3600, urgency: "normal" });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("momo_subs").delete().eq("endpoint", r.endpoint);
      }
    }
    return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(String((e as Error).message ?? e), { status: 500 });
  }
});
