# Farm with NASA Frontend (Static Web App)

Zero-build 3D web app built with vanilla ES Modules, locally bundled **Three.js** & **Leaflet** (`vendor/`), **NASA GIBS** WMTS tiles, and **NASA POWER** live + pre-fetched data (with on-demand per-station shards in `data/stations/`). Ready for direct deployment on **GitHub Pages** via `.github/workflows/pages.yml`.

- `index.html`: Animated opening page with SIRIUS brand, Day/Night & Audio toggles, **Enter Game**, and **Quick Demo (`?demo=1`)**.
- `home.html`: Interactive 3D Earth homepage introducing Farm with NASA, 4-step guide, 4-pillar scoring breakdown, team showcase, and NASA data links.
- `game.html`: Playable 3D sustainable farming game (**10 curated global stations across 5 climate zones**, **4 Game Modes**, **Basic/Pro UI mode**, **Smallholder 1.8 ha vs. Commercial 57 ha**, keyboard shortcuts, and 10-year independent Stress-Test).
- `data.html` & `api.html`: Full NASA Earth observation dataset catalog, live API links, and transparent model limitations.
- `data-loader.js`: On-demand station shard loader (`data/stations/<id>.json`, ~440 KB each) + timeout/HTTP-status hardened live NASA POWER API client.

## Run locally

```bash
python -m http.server 8099 --directory frontend
```

Then open `http://localhost:8099/index.html` (opening page), `http://localhost:8099/home.html` (homepage), `http://localhost:8099/game.html` (game), or `http://localhost:8099/game.html?demo=1` (Quick Demo).
