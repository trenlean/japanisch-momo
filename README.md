# Momo Japanisch

Japanisch lernen mit Momo, vom ersten Hiragana bis JLPT N1. Installierbare Web-App (PWA): läuft nach dem ersten Öffnen komplett offline, Fortschritt bleibt auf dem Handy, Aussprache über die japanische Stimme des Geräts.

## Aufs Handy

- **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.
- **iPhone (Safari):** Seite öffnen → Teilen → „Zum Home-Bildschirm“.

Fortschritt aus der Claude-Version übernehmen: dort unter Profil „Sicherung kopieren“, hier unter Profil „Sicherung einfügen“.

## Aktualisieren

Bei Änderungen an `data/` die Versionsnummer `V` in `sw.js` erhöhen, sonst behalten installierte Apps die alten Lerndaten.

## Quellen und Lizenzen

- Kanji-Daten: KANJIDIC2 der Electronic Dictionary Research and Development Group (EDRDG), CC BY-SA 4.0, über jmdict-simplified. Ergänzende Vokabeln aus JMdict (EDRDG), CC BY-SA 4.0.
- Strichfolgen (`data/strokes-*.json`): KanjiVG von Ulrich Apel, CC BY-SA 3.0.
- Deutsche Kanji-Bedeutungen, Kernvokabeln und Grammatik-Lektionen selbst verfasst.

Die Datendateien stehen unter den jeweiligen CC BY-SA-Lizenzen.

## Tägliche Erinnerungen (Push)

Die App schickt auf Wunsch einmal am Tag eine Benachrichtigung, aber nur, wenn an dem Tag noch nicht gelernt wurde. Dafür läuft im Supabase-Projekt vom Schuldenbuch ein kleiner Zusatz (eigene Tabelle `momo_subs`, eigene Funktion `momo-remind`; die VAPID-Schlüssel werden mitbenutzt).

Einmalig einrichten im [Supabase-Dashboard](https://supabase.com/dashboard/project/klexxrnvaglqywzblyna):

1. **SQL Editor** → New query → Inhalt von [`supabase/erinnerungen.sql`](supabase/erinnerungen.sql) einfügen → Run.
2. **Edge Functions** → Deploy a new function → Via Editor → Name `momo-remind` → Inhalt von [`supabase/functions/momo-remind/index.ts`](supabase/functions/momo-remind/index.ts) einfügen → Deploy.
3. In der Funktion `momo-remind` unter **Details/Settings** „Verify JWT“ (bzw. „Enforce JWT verification“) **ausschalten** und speichern.

Dann in der App unter Profil „Tägliche Erinnerung“ einschalten und Uhrzeit wählen. iPhone: Erinnerungen gehen nur, wenn die App über „Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).

Sofort testen: im SQL Editor `update momo_subs set remind_min = 360, learned_day = null, sent_day = null;` ausführen, spätestens nach 15 Minuten kommt die Benachrichtigung.
