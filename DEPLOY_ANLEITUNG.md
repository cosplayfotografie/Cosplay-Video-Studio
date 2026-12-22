# Auf GitHub Pages veröffentlichen (Kurzanleitung)

Dieser Ordner (`github/`) ist **komplett eigenständig** – du kannst seinen Inhalt direkt in ein neues GitHub-Repository hochladen.

## Schritt 1: Neues Repository auf GitHub erstellen
1. Öffne GitHub → **New repository**
2. Name z. B.: `cosplay-video-studio`
3. Sichtbarkeit: **Public** (für kostenloses GitHub Pages)
4. **Create repository** klicken

## Schritt 2: Inhalt des `github/`-Ordners hochladen
### Variante A: Direkt im Browser (ohne Git)
1. Im neuen Repository auf **Add file → Upload files** klicken.
2. **Alle Dateien und Unterordner IN `github/`** hineinziehen:
   - `index.html`, `styles.css`, `README.md`, `LICENSE`, `.gitignore`, `.nojekyll`
   - `mask-reveal/`
   - `gacha-card/`
   - `booster-pack/`
3. Unten auf **Commit changes** klicken.

*(Wichtig: Lade den **Inhalt** von `github/` ins Wurzelverzeichnis des Repos hoch – nicht den äußeren Ordner `github/` selbst!)*

### Variante B: Per Git CLI
```bash
cd github
git init
git add .
git commit -m "Initial commit: Cosplay Video Studio"
git branch -M main
git remote add origin https://github.com/DEIN-USERNAME/cosplay-video-studio.git
git push -u origin main
```

## Schritt 3: GitHub Pages aktivieren
1. Im Repository oben auf **Settings** → links auf **Pages**.
2. Unter **Build and deployment → Source**: **Deploy from a branch**.
3. Branch: **`main`**, Ordner: **`/ (root)`** → **Save** klicken.
4. Nach ca. 30–60 Sekunden ist deine Übersichtsseite live unter:
   `https://DEIN-USERNAME.github.io/cosplay-video-studio/`

## Schritt 4: README-Link anpassen (optional)
Ersetze in der `README.md` den Platzhalter `DEIN-USERNAME` / `DEIN-REPO` durch deinen echten GitHub-Pages-Link.
