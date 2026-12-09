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

## Erinnerungen (Push)

Wie bei Duolingo meldet sich Momo automatisch, solange an dem Tag noch nicht gelernt wurde: bis zu 4× am Tag (ca. 9, 13, 18 und 21:30 Uhr, jeden Tag leicht verschoben), mit wechselnden Texten je nach Tageszeit, Serie und fälligen Karten. Nach 3–7 Tagen Pause 2× am Tag, danach 1× am Tag. Sobald gelernt wurde, ist für den Tag Ruhe. Alternativ in der App „Einmal abends“ wählen.

Dafür läuft im Supabase-Projekt vom Schuldenbuch ein kleiner Zusatz (eigene Tabelle `momo_subs`, eigene Funktion `momo-remind`; die VAPID-Schlüssel werden mitbenutzt).

Einmalig einrichten im [Supabase-Dashboard](https://supabase.com/dashboard/project/klexxrnvaglqywzblyna):

1. **SQL Editor** → New query → Inhalt von [`supabase/erinnerungen.sql`](supabase/erinnerungen.sql) einfügen → Run.
2. **Edge Functions** → Deploy a new function → Via Editor → Name `momo-remind` → Inhalt von [`supabase/functions/momo-remind/index.ts`](supabase/functions/momo-remind/index.ts) einfügen → Deploy.
3. In der Funktion `momo-remind` unter **Details/Settings** „Verify JWT“ (bzw. „Enforce JWT verification“) **ausschalten** und speichern.

Dann in der App unter Profil „Erinnerungen“ einschalten. iPhone: geht nur, wenn die App über „Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).

Sofort testen: im SQL Editor `update momo_subs set learned_day = null, sent_day = null, sent_n = 0;` ausführen, innerhalb von 10 Minuten kommt eine Benachrichtigung (zwischen 9 und 24 Uhr).
