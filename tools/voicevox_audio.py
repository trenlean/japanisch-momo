#!/usr/bin/env python3
"""Vertont alle Texte, die die App vorliest, mit einer laufenden VOICEVOX-Engine.

Aufruf: python3 tools/voicevox_audio.py [--shard I --of N] [--engine URL] [--out audio]
Dateien landen unter audio/<2 Zeichen>/<hash>.mp3. Der Hash ist FNV-1a (32 Bit) über die
UTF-16-Codeeinheiten des Textes, genau wie audioKey() in app.js. Vorhandene Dateien werden übersprungen.
"""
import argparse, json, os, re, subprocess, sys, tempfile, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Sprecher (Name, Stil). Die erste verfügbare wird genommen. Bei Änderung die Quellenangabe in index.html anpassen.
SPEAKERS = [("No.7", "アナウンス"), ("No.7", "ノーマル")]
DEMO = ["こんにちは。わたしはモモです。", "こんにちは。わたしはモモです。いっしょに日本語を勉強しましょう。"]

def plain(s): return re.sub(r"[\[\]]", "", s)

def fnv(text):
    h = 0x811c9dc5
    b = text.encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 0x01000193) & 0xffffffff
    return "%08x" % h

def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f: return json.load(f)

def collect():
    """Liefert {gesprochener Text: Text mit Kanji für bessere Betonung oder None}."""
    out = {}
    def add(say, src=None):
        say = plain(say).strip()
        if say and (say not in out or (out[say] is None and src)): out[say] = src
    for t in DEMO: add(t)
    for k in load("kana.json"): add(k["c"])
    for k in load("kanji.json"):
        on, kun = k.get("on", []), k.get("kun", [])
        add("、".join(on[:2] + [re.sub(r"[.\-]", "", x) for x in kun[:2]]) or k["k"])
        if on: add("、".join(on))
    for v in load("vocab.json"):
        add(v["r"], plain(v["w"]) if v["w"] != v["r"] else None)
    for g in load("grammar.json"):
        for e in g["ex"]: add(e[1], plain(e[0]))
    return out

def kata(s):
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in s)

VOW = {}
for row, v in [("アカサタナハマヤラワガザダバパァャ", "a"), ("イキシチニヒミリギジヂビピィ", "i"),
               ("ウクスツヌフムユルグズヅブプゥュヴ", "u"), ("エケセテネヘメレゲゼデベペェ", "e"),
               ("オコソトノホモヨロヲゴゾドボポォョ", "o")]:
    for c in row: VOW[c] = v

def norm(s):
    """Grobe Lautform zum Vergleichen: Längen, は/わ, を/お usw. gleichsetzen."""
    s = re.sub(r"[^ァ-ヺー]", "", kata(s))
    s = s.translate(str.maketrans("ハヲヘヅヂ", "ワオエズジ"))
    out = []
    for c in s:
        prev = VOW.get(out[-1]) if out else None
        if c == "ー" or (prev and ((c == "ウ" and prev in "ou") or (c == "イ" and prev == "e") or VOW.get(c) == prev and c in "アイウエオ")):
            out.append(":")
        else: out.append(c)
    return "".join(out).replace("ワ", "ハ")

def api(base, path, params=None, body=None):
    url = base + path + ("?" + urllib.parse.urlencode(params) if params else "")
    data = json.dumps(body).encode() if body is not None else (b"" if params is not None else None)
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST" if data is not None else "GET")
    with urllib.request.urlopen(req, timeout=120) as r: return r.read()

def pick_speaker(base):
    sp = json.loads(api(base, "/speakers"))
    for name, style in SPEAKERS:
        for s in sp:
            if s["name"] == name:
                for st in s["styles"]:
                    if st["name"] == style: return st["id"], f"{name} ({style})"
    sys.exit("Sprecher No.7 nicht gefunden: " + ", ".join(s["name"] for s in sp))

def moras(q):
    return "".join(m["text"] for ph in q["accent_phrases"] for m in ph["moras"])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", default="http://127.0.0.1:50021")
    ap.add_argument("--out", default=os.path.join(ROOT, "audio"))
    ap.add_argument("--shard", type=int, default=0); ap.add_argument("--of", type=int, default=1)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--have", default=os.path.join(ROOT, "audio"), help="Ordner mit schon fertigen Dateien")
    a = ap.parse_args()
    items = sorted(collect().items())
    items = [x for i, x in enumerate(items) if i % a.of == a.shard]
    todo = [(say, src) for say, src in items if not os.path.exists(path_for(a.out, say)) and not os.path.exists(path_for(a.have, say))]
    if a.limit: todo = todo[:a.limit]
    print(f"{len(items)} Texte in diesem Teil, {len(todo)} fehlen noch", flush=True)
    if not todo: return
    import shutil
    if not shutil.which("ffmpeg"): sys.exit("ffmpeg fehlt")
    sid, sname = pick_speaker(a.engine); print("Sprecher:", sname, sid, flush=True)
    t0, used_src, fails = time.time(), 0, 0
    tmp = tempfile.mkdtemp()
    for n, (say, src) in enumerate(todo, 1):
        try:
            q = None
            if src:  # Kanji-Text gibt natürlichere Betonung, aber nur wenn die Lesung stimmt
                qs = json.loads(api(a.engine, "/audio_query", {"text": src, "speaker": sid}))
                if norm(moras(qs)) == norm(say): q = qs; used_src += 1
            if q is None: q = json.loads(api(a.engine, "/audio_query", {"text": say, "speaker": sid}))
            q.update(speedScale=1.0, prePhonemeLength=0.08, postPhonemeLength=0.15, outputSamplingRate=24000, outputStereo=False)
            wav = api(a.engine, "/synthesis", {"speaker": sid}, q)
            w = os.path.join(tmp, "a.wav"); open(w, "wb").write(wav)
            dst = path_for(a.out, say); os.makedirs(os.path.dirname(dst), exist_ok=True)
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", w, "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", dst + ".tmp.mp3"], check=True)
            os.replace(dst + ".tmp.mp3", dst)
        except Exception as e:
            fails += 1; print("FEHLER", repr(say), e, file=sys.stderr, flush=True)
        if n % 200 == 0: print(f"{n}/{len(todo)} in {time.time()-t0:.0f}s (Kanji-Betonung: {used_src})", flush=True)
    print(f"fertig: {len(todo)-fails} Dateien, {fails} Fehler, {time.time()-t0:.0f}s", flush=True)
    if fails > max(10, len(todo) // 50): sys.exit("zu viele Fehler")

def path_for(out, say):
    h = fnv(say); return os.path.join(out, h[:2], h + ".mp3")

if __name__ == "__main__":
    main()
