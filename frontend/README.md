# Farm with NASA Frontend (Static Web App)

Zero-build web app built with vanilla ES Modules, **Leaflet**, **NASA GIBS** WMTS tiles, and **NASA POWER** live + pre-fetched data. Ready for direct deployment on **GitHub Pages**.

- `index.html`: Minimal opening page with centered game title, "Enter Game" button, and top toolbar (Home, Language, Day/Night).
- `home.html`: Full project homepage introducing Farm with NASA, 5-continent NASA datasets, and launching `game.html`.
- `game.html`: Playable 4-step sustainable farming game.

## Run locally

```bash
cd frontend
python -m http.server 8080
```

Then open `http://localhost:8080` (opening page), `http://localhost:8080/home.html` (homepage), or `http://localhost:8080/game.html` (game).
