# TerraPulse Frontend (Static Web App)

Zero-build web app built with vanilla ES Modules, **Leaflet**, **NASA GIBS** WMTS tiles, and **NASA POWER** live + pre-fetched data. Ready for direct deployment on **GitHub Pages**.

- `index.html`: Landing page introducing TerraPulse, 5-continent NASA datasets, and launching `game.html` in a new tab.
- `game.html`: Playable 4-step sustainable farming game.

## Run locally

```bash
cd frontend
python -m http.server 8080
```

Then open `http://localhost:8080` (homepage) or `http://localhost:8080/game.html` (game).
