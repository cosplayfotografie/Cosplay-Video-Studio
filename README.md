# Cosplay Video Studio

Eine Sammlung aus **3 browserbasierten HTML5-Tools**, mit denen du aus deinen bearbeiteten Cosplay- und Porträtfotos direkt kurze, flüssige Reels/TikToks/Shorts erstellen kannst – **100 % lokal im Browser**, ohne Installation, ohne Server und ohne Cloud-Upload.

> **Live-Demo (GitHub Pages):** `https://DEIN-USERNAME.github.io/DEIN-REPO/`  
> *(Ersetze `DEIN-USERNAME` und `DEIN-REPO` nach dem Hochladen mit deinem GitHub-Namen und Repository-Namen.)*

---

## Enthaltene Tools

### 1. MaskReveal Studio (`mask-reveal/`)
Erstellt **Lightroom-artige Masken-Breakdown-Videos** aus einem **Vorher- und Nachher-Bild**.
- Interaktive **lineare**, **radiale** und **Pinsel-Masken** direkt auf dem Canvas zeichnen & verschieben
- Animierte Hilfslinien, Cursor/Pinsel-Nachzeichnung & leuchtende Beschriftungen (`Mask1-Shadow` usw.)
- Optionaler **EXIF-Balken** unten (schwarz → weiß im Nachher-Reveal) mit automatischem JPEG-EXIF-Auslesen
- Vorher/Nachher-Modi (*Referenz-Stil* oder *Progressiv*) + Übergänge (*Schnitt, Überblendung, Wischblende, Blitz*)
- Optionales Audio-Mixing & JSON-Projekt-Vorlagen

### 2. GachaCard Studio (`gacha-card/`)
Verwandelt **1–10 Cosplay-Fotos** in epische **Gacha-Pull Character-Card Videos**.
- Einflug aus allen Richtungen (`1×`, `2×`, `3×`, `5×`, `10×`) + Stapel-Upload (`+ Alle Fotos`)
- Leichter Nebel, Auflade-Blitze, optionaler **Fake-Out Teaser (Lila → Gold/UR Upgrade!)**, Whiteout-Flash & **3D-Flip mit Explosion**
- Holografie-Foil, animierte Sterne, Charakter-Name, Franchise, Cosplayer-Tag & Foto-Credit
- 4 Seltenheiten (`R`, `SR`, `SSR`, `UR Holo`) & 4 Designs (`Astral Gold`, `Dark Gothic`, `Cyber Neon`, `Sakura Dream`)
- **Synthetisierte Web-Audio-Gacha-SFX** (Riser, Blitze, Bruch, Impact-Boom, Reveal-Akkord & Stern-Pings)
- Zoom bis **`1000 %`**, **4K-Ausgabe** (Hoch- & Querformat) & **Offline Frame-für-Frame-MP4-Export (`WebCodecs`)**

### 3. BoosterPack Studio (`booster-pack/`)
Inszeniert **2–6 Cosplay-Fotos** als **TCG Booster-Pack Opening**.
- Metallisches Foil-Booster-Pack mit frei editierbarem Titel, Edition & optionalem Logo
- Animierter **Laser-Riss** an der oberen Naht, abfliegende Foil-Lasche & Konfetti-Burst
- Karten gleiten aus dem Pack und werden per **Swipe/Flick** durchgeblättert – die letzte Karte ist die **Secret Holo Chase-Card**
- **Synthetisierte TCG-SFX** (Foil-Knistern, scharfes Aufreißen, Karten-Flick & Chase-Fanfare)
- Zoom bis **`1000 %`**, **4K-Ausgabe** & **Offline Frame-für-Frame-MP4-Export (`WebCodecs`)**

---

## Export & Kompatibilität

- **GachaCard Studio** und **BoosterPack Studio** nutzen **`WebCodecs` (`VideoEncoder` + `AudioEncoder`)** zusammen mit dem lokal beigelegten **`mp4-muxer.min.js`** für **asynchronen Frame-für-Frame-MP4-Export** (H.264 + AAC Stereo, `fastStart`). Dadurch laufen selbst **4K-Exporte** auf langsameren Rechnern garantiert ohne ausgelassene Frames und absolut synchron zum Ton.
- In Browsern ohne `WebCodecs` (oder bei expliziter Wahl von `WebM (VP9)`) greift automatisch ein **`MediaRecorder`-Fallback**.
- **Empfohlene Browser:** Aktuelles Chrome, Edge, Brave oder Opera.

## Datenschutz

Alle Bilder, Logos, Musikdateien und generierten Videos werden **ausschließlich lokal in deinem Browser** verarbeitet. Es werden keine Fotos an externe Server hochgeladen.

## Drittanbieter-Bibliothek

- **`mp4-muxer`** (`mp4-muxer.min.js`, v5.1.3) — MIT License, © Vanilagy.

## Social Media

- Instagram: [@fs_fotografie](https://www.instagram.com/fs_fotografie/)
- YouTube: [@cosplayfotografie](https://www.youtube.com/@cosplayfotografie)
- Instagram: [@cosplayfotografie](https://www.instagram.com/cosplayfotografie/)

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).
