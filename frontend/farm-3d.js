/**
 * Farm with NASA — Interactive 3D WebGL Farm Scene (Three.js)
 * - 3x3 spacious farm plots with realistic distinct 3D crop morphologies
 * - Infinite horizon terrain + distant Fog-of-War mist clouds
 * - Left-click & drag (or right-drag) to orbit 3D camera; scroll to zoom
 * - Upgraded glass Water Tank showing live internal water level; click for water details
 * - Clickable Barns: 1st click sends animals out to pasture, 2nd click brings them back inside
 * - Clickable River & Wooden Dock to send farmer for water
 * - Terrain-adapted Grazing & Feeding Zone matching player's climate & slope
 */

import * as THREE from './vendor/three.module.js';

function getPastureBiome(station) {
  if (!station) return 'temperate';
  const g = station.climate_group;
  const slope = station.slope_deg || 0;
  if (g === 1) return 'tropical';
  if (g === 2 || slope >= 5) return 'mediterranean';
  if (g === 3) return 'forest';
  if (g === 5) return 'dryland';
  return 'temperate';
}

function getTerrainProfile(station) {
  if (!station) return 'plains';
  const rain = station.rain_annual_mm ?? 900;
  const elev = station.elevation_m ?? 20;
  const slope = station.slope_deg ?? 1;
  const g = station.climate_group;
  if (rain < 420 || g === 4 || (g === 5 && rain < 500)) return 'desert';
  if (elev >= 220 || slope >= 4) return 'mountain';
  if (g === 1 && elev < 40) return 'coast_delta';
  if (g === 1 || g === 3) return 'forest';
  return 'plains';
}

export class Farm3DScene {
  constructor(canvasEl, { onSelectTile, onHoverTile, onClickRiver, onClickPasture, onClickTank, onClickBarn, onClickMeadow }) {
    this.canvas = canvasEl;
    this.onSelectTile = onSelectTile;
    this.onHoverTile = onHoverTile;
    this.onClickRiver = onClickRiver;
    this.onClickPasture = onClickPasture;
    this.onClickTank = onClickTank;
    this.onClickBarn = onClickBarn;
    this.onClickMeadow = onClickMeadow;

    this.farm = null;
    this.profiles = null;
    this.lang = 'en';
    this.selectedIdx = 4;
    this.hoverIdx = -1;
    this.viewOverlay = 'natural';
    this.resLevel = 3;
    this.gameHour = 9.0; // 0..24 driven by 25x game clock

    this.animalsOutside = false;
    this.time = 0;
    this._lastTs = performance.now();
    this._lastStateKey = '';
    this._lastBiomeKey = '';
    this._lastEnvKey = '';
    this.flyingBirds = [];
    this._isDisposed = false;

    // Camera orbit state (framed so Farmhouse, 9-Plot Bed & Red Barn all sit cleanly inside view!)
    this.camYaw = 0.0;
    this.camPitch = 0.72;
    this.camDist = 25.4;
    this.camTarget = new THREE.Vector3(0, 0.15, 0.6);

    // Farmer navigation
    this.farmerPos = new THREE.Vector3(-4.5, 0, 6.2);
    this.farmerTarget = null;
    this.farmerCallback = null;
    this.farmerCarryWater = 0;

    this.popups = [];
    this._popupLayer = this._ensurePopupLayer();

    this._initThree();
    this._buildStaticWorld();
    this._buildFarmer();
    this._bindEvents();
    this.resize();
    this._loop();
  }

  _ensurePopupLayer() {
    const parent = this.canvas.parentElement;
    if (!parent) return null;
    let layer = parent.querySelector('.farm3d-popups');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'farm3d-popups';
      parent.appendChild(layer);
    }
    return layer;
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xdcfce7, 0.014);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 220);
    this._updateCamera();

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x84cc16, 1.05);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfffbeb, 1.45);
    this.dirLight.position.set(16, 24, 14);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 70;
    const d = 20;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.scene.add(this.dirLight);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.clickables = [];
    this.tileMeshes = [];
    this.animalEntries = []; // { mesh, homePos, pasturePos }
    this.rainParticles = null;
    this.snowParticles = null;
    this._colDayGround = new THREE.Color(0xc2f284);
    this._colNightGround = new THREE.Color(0x36584b);
    this._colFrostGround = new THREE.Color(0xcbd5e1);
    this._colDayFog = new THREE.Color(0xdcfce7);
    this._colDuskFog = new THREE.Color(0xfdba74);
    this._colNightFog = new THREE.Color(0x0f172a);
    this._colStormFog = new THREE.Color(0x64748b);
    this._colDayLight = new THREE.Color(0xfffbeb);
    this._colDuskLight = new THREE.Color(0xfb923c);
    this._colNightLight = new THREE.Color(0xcbd5e1);
    this._colDayHemi = new THREE.Color(0xf0f9ff);
    this._colNightHemi = new THREE.Color(0x93c5fd);
    this._colDayHemiG = new THREE.Color(0x84cc16);
    this._colNightHemiG = new THREE.Color(0x1e293b);
  }

  _updateCamera() {
    const cx = this.camTarget.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const cy = this.camTarget.y + Math.sin(this.camPitch) * this.camDist;
    const cz = this.camTarget.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.camTarget);
  }

  _createGrassTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#9ae655');
    g.addColorStop(0.5, '#86db48');
    g.addColorStop(1, '#79cf3f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tones = ['#a8ee66', '#72c83a', '#b6f275', '#68be34'];
    for (let i = 0; i < 360; i++) {
      ctx.fillStyle = tones[i % tones.length];
      const x = (i * 73) % 256;
      const y = (i * 137) % 256;
      ctx.fillRect(x, y, 4, 6);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(32, 32);
    return tex;
  }

  _buildStaticWorld() {
    // Expansive world ground stretching to horizon with lush meadow grass texture
    const groundGeo = new THREE.PlaneGeometry(240, 240);
    groundGeo.rotateX(-Math.PI / 2);
    this._biomeGroundColor = new THREE.Color(0xffffff);
    this._sunFactor = 1;
    const grassTex = this._createGrassTexture();
    this.groundMat = new THREE.MeshStandardMaterial({ map: grassTex, color: 0xffffff, roughness: 0.94 });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.receiveShadow = true;
    this.groundMesh.userData = { kind: 'ground' };
    this.scene.add(this.groundMesh);
    this.clickables.push(this.groundMesh);

    // Cozy scattered white-and-yellow meadow daisies + wooden top rail fences
    const daisyWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65 });
    const daisyCore = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
    const daisySpots = [
      [-8.2, -0.5], [-7.4, 2.2], [-9.6, 3.8], [-6.8, -6.2], [-2.5, -7.2], [2.8, -7.4],
      [6.8, -6.2], [8.2, -0.6], [7.8, 4.4], [11.6, 5.2], [-11.8, -1.2], [4.5, 6.6],
      [-6.5, 6.2], [0.8, 6.8], [-12.2, 5.6], [12.4, -1.8],
    ];
    daisySpots.forEach(([dx, dz], idx) => {
      const petal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.05, 7), daisyWhite);
      petal.position.set(dx, 0.05, dz);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), daisyCore);
      core.position.set(dx, 0.09, dz);
      this.scene.add(petal, core);
      if (idx % 4 === 0) {
        const rock = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), pebbleMat);
        rock.scale.set(1.25, 0.65, 1.0);
        rock.position.set(dx + 0.65, 0.14, dz + 0.35);
        rock.castShadow = true;
        this.scene.add(rock);
      }
    });

    // Cute wooden fences framing the upper meadow
    const fenceMat = new THREE.MeshStandardMaterial({ color: 0xc0844d, roughness: 0.85 });
    [[-8.5, -7.6], [-4.5, -7.6], [5.5, -7.6], [9.5, -7.6]].forEach(([fx, fz]) => {
      for (let p = -1; p <= 1; p++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 0.18), fenceMat);
        post.position.set(fx + p * 1.1, 0.45, fz);
        post.castShadow = true;
        this.scene.add(post);
      }
      [0.34, 0.68].forEach((ry) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.08), fenceMat);
        rail.position.set(fx, ry, fz);
        rail.castShadow = true;
        this.scene.add(rail);
      });
    });

    // Soft radial-gradient atmospheric horizon mist sprites (replaces hard geometry blobs)
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 128;
    mistCanvas.height = 128;
    const mCtx = mistCanvas.getContext('2d');
    const grad = mCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(241, 249, 244, 0.48)');
    grad.addColorStop(0.5, 'rgba(226, 240, 232, 0.22)');
    grad.addColorStop(1, 'rgba(226, 240, 232, 0)');
    mCtx.fillStyle = grad;
    mCtx.fillRect(0, 0, 128, 128);
    const mistTex = new THREE.CanvasTexture(mistCanvas);
    this.mistSprites = [];
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      const rad = 28 + (i % 3) * 7;
      const spMat = new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0.72, depthWrite: false });
      const sp = new THREE.Sprite(spMat);
      sp.scale.set(16 + (i % 3) * 4, 5.5, 1);
      sp.position.set(Math.cos(ang) * rad, 1.4, Math.sin(ang) * rad);
      sp.userData = { baseAng: ang, rad, spd: 0.008 + (i % 4) * 0.003 };
      this.scene.add(sp);
      this.mistSprites.push(sp);
    }

    // Stone footpath from farmhouse to field
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.95 });
    const path1 = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.05, 1.0), pathMat);
    path1.position.set(-7.5, 0.025, -2.5);
    path1.receiveShadow = true;
    this.scene.add(path1);

    this._buildRiver(pathMat);
    this._buildFarmhouse();
    this.tankWaterMesh = null;
    this._buildBarn();

    this.pastureGroup = new THREE.Group();
    this.pastureGroup.position.set(10.2, 0, 3.2);
    this.scene.add(this.pastureGroup);

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.gridGroup = new THREE.Group();
    this.scene.add(this.gridGroup);

    this.meadowFlowersGroup = new THREE.Group();
    this.scene.add(this.meadowFlowersGroup);

    this.scalePropsGroup = new THREE.Group();
    this.scene.add(this.scalePropsGroup);
    this._lastScaleMode = '';
    this.satDishGroup = null;

    // Click target ring
    const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.targetRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.0, side: THREE.DoubleSide });
    this.targetRing = new THREE.Mesh(ringGeo, this.targetRingMat);
    this.targetRing.position.y = 0.06;
    this.scene.add(this.targetRing);

    // Rain particles
    const rainCount = 240;
    const rainPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 32;
      rainPos[i * 3 + 1] = Math.random() * 14 + 1;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 28;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.14, transparent: true, opacity: 0.75 });
    this.rainParticles = new THREE.Points(rainGeo, rainMat);
    this.rainParticles.visible = false;
    this.scene.add(this.rainParticles);

    // Snow particles (for freezing temps <= 2 C)
    const snowCount = 220;
    const snowPos = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 34;
      snowPos[i * 3 + 1] = Math.random() * 14 + 0.5;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 30;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({ color: 0xf8fafc, size: 0.22, transparent: true, opacity: 0.88 });
    this.snowParticles = new THREE.Points(snowGeo, snowMat);
    this.snowParticles.visible = false;
    this.scene.add(this.snowParticles);
  }

  _buildRiver(pathMat) {
    this.riverGroup = new THREE.Group();

    // Footpath leading south to the river dock (hidden automatically when biome has no river)
    const riverPath = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.05, 6.2),
      pathMat || new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.95 })
    );
    riverPath.position.set(-3.4, 0.025, 5.8);
    riverPath.receiveShadow = true;
    this.riverGroup.add(riverPath);

    const bankMat = new THREE.MeshStandardMaterial({ color: 0xd6b88d, roughness: 0.95 });
    const bankNorth = new THREE.Mesh(new THREE.BoxGeometry(240, 0.12, 0.7), bankMat);
    bankNorth.position.set(0, 0.04, 7.6);
    bankNorth.receiveShadow = true;
    this.riverGroup.add(bankNorth);

    const bankSouth = new THREE.Mesh(new THREE.BoxGeometry(240, 0.12, 0.7), bankMat);
    bankSouth.position.set(0, 0.04, 11.4);
    bankSouth.receiveShadow = true;
    this.riverGroup.add(bankSouth);

    this.riverWaterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.18,
      metalness: 0.15,
      transparent: true,
      opacity: 0.9,
    });
    this.riverWater = new THREE.Mesh(new THREE.BoxGeometry(240, 0.14, 3.2), this.riverWaterMat);
    this.riverWater.position.set(0, 0.03, 9.5);
    this.riverWater.receiveShadow = true;
    this.riverGroup.add(this.riverWater);

    // Wooden Dock (scenic only — irrigation uses fixed seasonal NASA water budget)
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 });
    const dock = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 2.0), woodMat);
    dock.position.set(-3.4, 0.15, 7.9);
    dock.castShadow = true;
    dock.receiveShadow = true;
    this.riverGroup.add(dock);

    [[-4.4, 8.7], [-2.4, 8.7], [-4.4, 7.1], [-2.4, 7.1]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.65, 8), woodMat);
      post.position.set(px, 0.24, pz);
      post.castShadow = true;
      this.riverGroup.add(post);
    });

    const alertGeo = new THREE.RingGeometry(1.25, 1.55, 28);
    alertGeo.rotateX(-Math.PI / 2);
    this.riverAlertMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0, side: THREE.DoubleSide });
    this.riverAlertRing = new THREE.Mesh(alertGeo, this.riverAlertMat);
    this.riverAlertRing.position.set(-3.4, 0.25, 7.9);
    this.riverGroup.add(this.riverAlertRing);

    this.scene.add(this.riverGroup);
  }

  _disposeGroup(group) {
    if (!group) return;
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  _buildFarmhouse() {
    const house = new THREE.Group();
    house.position.set(-8.8, 0, -3.4);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(4.0, 0.35, 3.4),
      new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.9 })
    );
    plinth.position.y = 0.175;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    house.add(plinth);

    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 2.1, 3.0),
      new THREE.MeshStandardMaterial({ color: 0xfff7ed, roughness: 0.8 })
    );
    walls.position.y = 1.4;
    walls.castShadow = true;
    walls.receiveShadow = true;
    house.add(walls);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(3.15, 1.75, 4),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.68 })
    );
    roof.position.y = 3.25;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    house.add(roof);

    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 1.2, 0.48),
      new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.85 })
    );
    chimney.position.set(1.0, 3.4, -0.5);
    chimney.castShadow = true;
    house.add(chimney);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 1.3, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 })
    );
    door.position.set(0, 1.0, 1.52);
    house.add(door);

    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.15,
      roughness: 0.3,
    });
    [-1.05, 1.05].forEach((wx) => {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.08), this.windowMat);
      win.position.set(wx, 1.5, 1.52);
      house.add(win);
    });

    const porch = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.12, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85 })
    );
    porch.position.set(0, 1.9, 1.85);
    porch.castShadow = true;
    house.add(porch);

    house.traverse((obj) => {
      if (obj.isMesh) {
        obj.userData = { kind: 'house' };
        this.clickables.push(obj);
      }
    });
    this.farmhouseGroup = house;
    this.scene.add(house);
  }

  _buildWaterTank() {
    const tankGroup = new THREE.Group();
    tankGroup.position.set(-10.0, 0, 2.2);

    // Octagonal stone base
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.65, 0.24, 16),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 })
    );
    pad.position.y = 0.12;
    pad.receiveShadow = true;
    tankGroup.add(pad);

    // Steel-braced trestle legs
    const legMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.45, roughness: 0.5 });
    [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.35, 10), legMat);
      leg.position.set(lx, 0.85, lz);
      leg.castShadow = true;
      tankGroup.add(leg);
    });

    // Platform deck
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(1.28, 1.32, 0.16, 24),
      new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.35, roughness: 0.6 })
    );
    deck.position.y = 1.54;
    deck.castShadow = true;
    tankGroup.add(deck);

    // Crystal-clear glass cylinder tank
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.12, 2.4, 24),
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.26,
        roughness: 0.08,
        metalness: 0.05,
        depthWrite: false,
      })
    );
    shell.position.y = 2.82;
    tankGroup.add(shell);

    // Metallic level bands (25%, 50%, 75%)
    [2.2, 2.8, 3.4, 3.98].forEach((by) => {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(1.13, 0.035, 8, 28),
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.35 })
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = by;
      tankGroup.add(band);
    });

    // Dynamic inner blue water column
    this.tankWaterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.28,
      roughness: 0.15,
      transparent: true,
      opacity: 0.88,
    });
    this.tankWaterMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.0, 1.0, 2.25, 22),
      this.tankWaterMat
    );
    this.tankWaterMesh.position.y = 1.7;
    tankGroup.add(this.tankWaterMesh);

    // Domed silver-blue roof cap + finial
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(1.24, 0.72, 24),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.3, roughness: 0.4 })
    );
    cap.position.y = 4.38;
    cap.castShadow = true;
    tankGroup.add(cap);

    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.5 })
    );
    finial.position.y = 4.8;
    tankGroup.add(finial);

    // Outlet pipe
    const pipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.85, 8),
      legMat
    );
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(1.4, 1.68, 0);
    tankGroup.add(pipe);

    tankGroup.traverse((obj) => {
      if (obj.isMesh) obj.userData = { kind: 'tank' };
    });
    this.clickables.push(pad, shell, deck, cap);
    this.scene.add(tankGroup);
  }

  _buildBarn() {
    const barn = new THREE.Group();
    barn.position.set(8.8, 0, -3.4);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 2.2, 3.0),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.76 })
    );
    body.position.y = 1.1;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData = { kind: 'barn' };
    barn.add(body);
    this.clickables.push(body);

    const trimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.52, 0.08), trimMat);
    doorFrame.position.set(0, 0.78, 1.52);
    doorFrame.userData = { kind: 'barn' };
    barn.add(doorFrame);
    this.clickables.push(doorFrame);

    const doorInner = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 1.34, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.82 })
    );
    doorInner.position.set(0, 0.72, 1.53);
    doorInner.userData = { kind: 'barn' };
    barn.add(doorInner);

    // Crisp white cross-braces on barn doors (matches reference artwork!)
    [-0.55, 0.55].forEach((rot) => {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.09, 0.12), trimMat);
      brace.position.set(0, 0.72, 1.55);
      brace.rotation.z = rot;
      barn.add(brace);
    });

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(3.05, 1.55, 4),
      new THREE.MeshStandardMaterial({ color: 0x476996, roughness: 0.7 })
    );
    roof.position.y = 2.96;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    roof.userData = { kind: 'barn' };
    barn.add(roof);
    this.clickables.push(roof);

    // Visible 3D Barn Cooling Fan (hidden until player builds ❄️ Làm mát!)
    this.barnCoolerGroup = new THREE.Group();
    this.barnCoolerGroup.position.set(0, 3.65, 0);
    const fanHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: 0xbae6fd, metalness: 0.35, roughness: 0.4 })
    );
    this.barnCoolerGroup.add(fanHub);
    this.barnFanBlades = new THREE.Group();
    this.barnFanBlades.position.y = 0.18;
    [0, Math.PI / 2].forEach((ang) => {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.04, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35 })
      );
      blade.rotation.y = ang;
      this.barnFanBlades.add(blade);
    });
    this.barnCoolerGroup.add(this.barnFanBlades);
    this.barnCoolerGroup.visible = false;
    barn.add(this.barnCoolerGroup);

    const fenceMat = new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.88 });
    const addFenceRail = (x, z, w, d) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), fenceMat);
      rail.position.set(x, 0.42, z);
      rail.castShadow = true;
      barn.add(rail);
    };
    addFenceRail(0, 3.4, 4.2, 0.1);
    addFenceRail(-2.1, 2.4, 0.1, 2.0);
    addFenceRail(2.1, 2.4, 0.1, 2.0);

    const trough = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.28, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 })
    );
    trough.position.set(-1.1, 0.14, 2.5);
    barn.add(trough);

    const hay = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 0.6, 12),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.95 })
    );
    hay.rotation.z = Math.PI / 2;
    hay.position.set(1.2, 0.35, 2.4);
    hay.castShadow = true;
    barn.add(hay);

    this.barnAnimalsGroup = new THREE.Group();
    this.scene.add(this.barnAnimalsGroup);
    this.barnGroup = barn;
    this.scene.add(barn);
  }

  _rebuildScaleProps(scaleMode = 'commercial') {
    if (this._lastScaleMode === scaleMode) return;
    this._lastScaleMode = scaleMode;
    this._disposeGroup(this.scalePropsGroup);
    this.satDishGroup = null;

    const isSmall = scaleMode === 'smallholder';
    if (this.farmhouseGroup) this.farmhouseGroup.scale.setScalar(isSmall ? 0.88 : 1.02);
    if (this.barnGroup) this.barnGroup.scale.setScalar(isSmall ? 0.86 : 1.06);
    if (this.gridGroup) this.gridGroup.scale.set(isSmall ? 0.94 : 1.0, 1.0, isSmall ? 0.94 : 1.0);

    // Shared stylized cozy materials matching the illustrated reference scenes
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x854d0e, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.85 });
    const woodFenceMat = new THREE.MeshStandardMaterial({ color: 0xc0844d, roughness: 0.88 });
    const whiteFenceMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
    const tanPathMat = new THREE.MeshStandardMaterial({ color: 0xe9cf9b, roughness: 0.95 });
    const pondRimMat = new THREE.MeshStandardMaterial({ color: 0xd6e8b8, roughness: 0.92 });
    const pondWaterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2, metalness: 0.08 });
    const lilyMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.75 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 });
    const redWallMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.75 });
    const blueRoofMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 });
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });

    const addFruitTree = (x, z, fruitHex, s = 1) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.scale.setScalar(s);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.25, 8), trunkMat);
      trunk.position.y = 0.62;
      trunk.castShadow = true;
      g.add(trunk);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1.05, 12, 10), leafMat);
      crown.position.y = 1.95;
      crown.scale.set(1.06, 0.95, 1.06);
      crown.castShadow = true;
      g.add(crown);
      if (fruitHex) {
        const fMat = new THREE.MeshStandardMaterial({ color: fruitHex, roughness: 0.45 });
        [[0.55, 2.2, 0.72], [-0.52, 2.05, 0.75], [0.05, 1.68, 0.95], [0.68, 1.72, -0.35], [-0.62, 2.35, -0.25]].forEach(([fx, fy, fz]) => {
          const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.15, 7, 7), fMat);
          fruit.position.set(fx, fy, fz);
          g.add(fruit);
        });
      }
      this.scalePropsGroup.add(g);
    };

    const addPond = (x, z, r = 1.65) => {
      const g = new THREE.Group();
      g.position.set(x, 0.185, z);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.22, r + 0.26, 0.05, 20), pondRimMat);
      rim.position.y = 0.025;
      rim.scale.set(1.15, 1, 0.9);
      rim.receiveShadow = true;
      const water = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.07, 20), pondWaterMat);
      water.position.y = 0.045;
      water.scale.set(1.12, 1, 0.86);
      g.add(rim, water);
      [[-0.55, 0.3], [0.48, -0.35], [0.1, 0.55]].forEach(([lx, lz]) => {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 10), lilyMat);
        pad.position.set(lx * (r / 1.6), 0.09, lz * (r / 1.6));
        g.add(pad);
      });
      [[r * 0.95, 0.5], [-r * 0.9, -0.45]].forEach(([rx, rz]) => {
        const rock = new THREE.Mesh(new THREE.SphereGeometry(0.24, 7, 6), rockMat);
        rock.scale.set(1.2, 0.6, 1.0);
        rock.position.set(rx, 0.12, rz);
        g.add(rock);
      });
      this.scalePropsGroup.add(g);
    };

    const addFenceRect = (cx, cz, w, d, mat = woodFenceMat, openSouth = false) => {
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const hw = w / 2;
      const hd = d / 2;
      const addSide = (x1, z1, x2, z2) => {
        const len = Math.hypot(x2 - x1, z2 - z1);
        const posts = Math.max(2, Math.round(len / 1.35) + 1);
        for (let i = 0; i < posts; i++) {
          const t = i / (posts - 1);
          const p = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.11), mat);
          p.position.set(x1 + (x2 - x1) * t, 0.31, z1 + (z2 - z1) * t);
          p.castShadow = true;
          g.add(p);
        }
        [0.24, 0.48].forEach((ry) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.05), mat);
          rail.position.set((x1 + x2) / 2, ry, (z1 + z2) / 2);
          rail.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
          g.add(rail);
        });
      };
      addSide(-hw, -hd, hw, -hd);
      addSide(-hw, -hd, -hw, hd);
      addSide(hw, -hd, hw, hd);
      if (!openSouth) addSide(-hw, hd, hw, hd);
      this.scalePropsGroup.add(g);
    };

    const addMiniRedShed = (x, z, s = 1) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.scale.setScalar(s);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 1.8), redWallMat);
      walls.position.y = 0.675;
      walls.castShadow = true;
      walls.receiveShadow = true;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.95, 4), blueRoofMat);
      roof.position.y = 1.8;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.08), whiteTrimMat);
      win.position.set(0, 0.72, 0.92);
      g.add(walls, roof, win);
      this.scalePropsGroup.add(g);
    };

    const addTanPath = (x, z, w, d) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), tanPathMat);
      p.position.set(x, 0.02, z);
      p.receiveShadow = true;
      this.scalePropsGroup.add(p);
    };

    // Neat wooden fence framing the 3x3 crop grid (shared cozy signature in both reference images!)
    const fSpan = isSmall ? 10.6 : 11.4;
    const fDepth = isSmall ? 9.8 : 10.5;
    addFenceRect(0, 0, fSpan, fDepth, woodFenceMat, false);

    if (isSmall) {
      // === SMALLHOLDER (1.8 ha) — Matches Reference Image 2 ===
      // 3 Apple trees framing the cozy farmhouse on the left
      addFruitTree(-11.8, -4.6, 0xef4444, 1.02);
      addFruitTree(-6.2, -5.6, 0xef4444, 0.85);
      addFruitTree(-11.6, 1.6, 0xef4444, 0.95);

      // Small fenced berry/veggie garden patch at front-left
      addFenceRect(-9.2, 3.6, 2.5, 2.1, woodFenceMat, false);
      [[-9.7, 3.3], [-8.8, 3.2], [-9.2, 3.9]].forEach(([bx, bz]) => {
        const bush = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 8), bushMat);
        bush.position.set(bx, 0.36, bz);
        bush.castShadow = true;
        this.scalePropsGroup.add(bush);
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), redWallMat);
        berry.position.set(bx + 0.18, 0.56, bz + 0.25);
        this.scalePropsGroup.add(berry);
      });

      // Tiny red tool shed right next to the main red barn
      addMiniRedShed(12.2, -3.5, 0.88);

      // Cozy fenced pond with 2 orange trees on the lower-right
      addPond(10.0, 3.6, 1.45);
      addFenceRect(10.0, 3.6, 4.4, 3.5, woodFenceMat, false);
      addFruitTree(8.2, 1.8, 0xf97316, 0.82);
      addFruitTree(11.8, 1.9, 0xf97316, 0.82);

      // Warm tan dirt path curving from farmhouse front door toward field
      addTanPath(-8.5, -0.6, 1.1, 2.4);
      addTanPath(-7.0, 1.2, 3.2, 1.0);
    } else {
      // === COMMERCIAL (57 ha) — Matches Reference Image 1 ===
      // 1) White-fenced Cow Pasture with red-roofed feeding shelter & spotted cows on upper-left hill
      addFenceRect(-5.6, -8.5, 7.6, 3.6, whiteFenceMat, false);
      // Red-roofed feeding trough shelter
      const troughG = new THREE.Group();
      troughG.position.set(-8.2, 0, -9.1);
      const tRoof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 1.2), new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.7 }));
      tRoof.position.y = 1.25;
      tRoof.castShadow = true;
      troughG.add(tRoof);
      [[-0.85, -0.45], [0.85, -0.45], [-0.85, 0.45], [0.85, 0.45]].forEach(([px, pz]) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), trunkMat);
        post.position.set(px, 0.6, pz);
        troughG.add(post);
      });
      const troughBox = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.32, 0.65), woodFenceMat);
      troughBox.position.y = 0.22;
      troughG.add(troughBox);
      this.scalePropsGroup.add(troughG);

      // 3 Cute Spotted Cows in the white-fenced pasture
      const spotMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
      [[-5.8, -8.3, 0.4], [-4.1, -9.0, -0.6], [-3.2, -7.8, 2.3]].forEach(([cx, cz, ry]) => {
        const cow = new THREE.Group();
        cow.position.set(cx, 0, cz);
        cow.rotation.y = ry;
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.52), whiteTrimMat);
        body.position.y = 0.54;
        body.castShadow = true;
        const spot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.54), spotMat);
        spot.position.set(-0.08, 0.58, 0);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.38), whiteTrimMat);
        head.position.set(0.56, 0.68, 0);
        cow.add(body, spot, head);
        [[-0.3, -0.16], [-0.3, 0.16], [0.3, -0.16], [0.3, 0.16]].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.11), spotMat);
          leg.position.set(lx, 0.15, lz);
          cow.add(leg);
        });
        this.scalePropsGroup.add(cow);
      });

      // 2) Tall Pale-Grey Cylindrical Grain Silo tucked right behind the red barn
      const siloMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.55 });
      const siloCapMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5 });
      const silo = new THREE.Group();
      silo.position.set(11.5, 0, -5.2);
      const sBody = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.98, 4.1, 18), siloMat);
      sBody.position.y = 2.05;
      sBody.castShadow = true;
      const sDome = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), siloCapMat);
      sDome.position.y = 4.1;
      sDome.castShadow = true;
      silo.add(sBody, sDome);
      this.scalePropsGroup.add(silo);

      // 3) Secondary Red Shed + Fenced Pig Pen on the far right
      addMiniRedShed(13.6, -4.4, 0.95);
      addFenceRect(13.5, -1.6, 3.6, 3.0, woodFenceMat, false);
      const pigMat = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.7 });
      [[12.8, -1.7, 0.5], [14.1, -1.3, -0.8], [13.5, -2.3, 1.9]].forEach(([px, pz, ry]) => {
        const pig = new THREE.Group();
        pig.position.set(px, 0, pz);
        pig.rotation.y = ry;
        const pb = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.4), pigMat);
        pb.position.y = 0.32;
        pb.castShadow = true;
        const ph = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.32), pigMat);
        ph.position.set(0.36, 0.38, 0);
        pig.add(pb, ph);
        this.scalePropsGroup.add(pig);
      });

      // 4) Large Blue Farm Pond surrounded by 4 Orange Trees on the lower-right
      addPond(10.6, 3.5, 1.95);
      addFruitTree(8.2, 1.6, 0xf97316, 0.88);
      addFruitTree(10.4, 0.9, 0xf97316, 0.88);
      addFruitTree(12.8, 1.7, 0xf97316, 0.88);
      addFruitTree(13.2, 4.2, 0xf97316, 0.84);

      // 5) Lush Round Green Trees on the left behind/beside farmhouse & warm tan connecting paths
      addFruitTree(-12.0, -3.6, null, 1.05);
      addFruitTree(-11.4, -0.2, null, 0.92);
      addTanPath(7.2, 0.5, 1.3, 8.8);
      addTanPath(2.0, -6.2, 10.4, 1.1);
    }
  }

  _rebuildPastureBiome(station) {
    const biome = getPastureBiome(station);
    const key = `${biome}_${station ? station.id : 'none'}`;
    if (this._lastBiomeKey === key) return;
    this._lastBiomeKey = key;

    while (this.pastureGroup.children.length) {
      this.pastureGroup.remove(this.pastureGroup.children[0]);
    }
    this.clickables = this.clickables.filter((m) => !m.userData || m.userData.kind !== 'pasture');

    const padColors = {
      tropical: 0x22c55e,
      mediterranean: 0x84cc16,
      forest: 0x16a34a,
      temperate: 0x65a30d,
      dryland: 0xca8a04,
    };
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, 0.18, 5.2),
      new THREE.MeshStandardMaterial({ color: padColors[biome], roughness: 0.92 })
    );
    pad.position.y = 0.09;
    pad.receiveShadow = true;
    pad.userData = { kind: 'pasture', biome };
    this.pastureGroup.add(pad);
    this.clickables.push(pad);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const addTree = (x, z, crownColor, crownScale = 1, flatTop = false) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.95, 7), trunkMat);
      trunk.position.set(x, 0.65, z);
      trunk.castShadow = true;
      this.pastureGroup.add(trunk);

      const crownGeo = flatTop
        ? new THREE.CylinderGeometry(0.75 * crownScale, 0.35 * crownScale, 0.42, 8)
        : new THREE.DodecahedronGeometry(0.62 * crownScale, 0);
      const crown = new THREE.Mesh(
        crownGeo,
        new THREE.MeshStandardMaterial({ color: crownColor, roughness: 0.85 })
      );
      crown.position.set(x, 1.32, z);
      crown.castShadow = true;
      this.pastureGroup.add(crown);
    };

    if (biome === 'tropical') {
      addTree(-1.5, -1.5, 0x15803d, 1.05);
      addTree(1.5, -1.4, 0x16a34a, 0.95);
      const pond = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0, 1.0, 0.08, 16),
        new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.25 })
      );
      pond.position.set(0.2, 0.19, 1.0);
      this.pastureGroup.add(pond);
    } else if (biome === 'mediterranean') {
      const terrace = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.32, 2.2),
        new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.9 })
      );
      terrace.position.set(0, 0.25, -1.3);
      terrace.receiveShadow = true;
      this.pastureGroup.add(terrace);
      addTree(-1.4, -1.2, 0x4d7c0f, 0.9);
      addTree(1.3, -1.0, 0x65a30d, 0.85);
    } else if (biome === 'forest') {
      addTree(-1.6, -1.6, 0x166534, 1.15);
      addTree(1.5, -1.5, 0x15803d, 1.1);
      addTree(1.6, 1.4, 0x22c55e, 0.9);
    } else if (biome === 'dryland') {
      addTree(-1.3, -1.3, 0x4d7c0f, 1.15, true);
      const trough = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.24, 0.45),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 })
      );
      trough.position.set(0.9, 0.24, 1.1);
      this.pastureGroup.add(trough);
    } else {
      addTree(-1.6, -1.6, 0x15803d, 1.0);
      const hay = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.55, 12),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.92 })
      );
      hay.rotation.z = Math.PI / 2;
      hay.position.set(1.2, 0.44, 1.1);
      hay.castShadow = true;
      this.pastureGroup.add(hay);
    }
  }

  _createFlyingBird(radius, height, speed, phase) {
    const bird = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.34), bodyMat);
    bird.add(body);
    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.16), wingMat);
    leftWing.position.set(-0.24, 0.04, 0);
    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.16), wingMat);
    rightWing.position.set(0.24, 0.04, 0);
    bird.add(leftWing, rightWing);
    bird.userData = { radius, height, speed, phase, leftWing, rightWing };
    this.envGroup.add(bird);
    this.flyingBirds.push(bird);
  }

  _rebuildEnvironment(station) {
    const profile = getTerrainProfile(station);
    const key = `${profile}_${station ? station.id : 'none'}`;
    if (this._lastEnvKey === key) return;
    this._lastEnvKey = key;

    this._disposeGroup(this.envGroup);
    this.flyingBirds = [];

    const groundColors = {
      desert: 0xe2c792,
      mountain: 0xd8f0d0,
      coast_delta: 0xe6fae0,
      forest: 0xcbeec6,
      plains: 0xf4fff0,
    };
    if (this._biomeGroundColor) {
      this._biomeGroundColor.setHex(groundColors[profile] || 0xf4fff0);
    }
    if (this.riverGroup) {
      this.riverGroup.visible = profile !== 'desert';
    }

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const addPine = (x, z, scale = 1) => {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.22 * scale, 1.4 * scale, 6), trunkMat);
      t.position.set(x, 0.7 * scale, z);
      t.castShadow = true;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.1 * scale, 1.9 * scale, 7), new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.85 }));
      c1.position.set(x, 2.0 * scale, z);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.8 * scale, 1.4 * scale, 7), new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85 }));
      c2.position.set(x, 2.9 * scale, z);
      c2.castShadow = true;
      this.envGroup.add(t, c1, c2);
    };
    const addLeafTree = (x, z, scale = 1, col = 0x22c55e) => {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.20 * scale, 0.28 * scale, 1.25 * scale, 8), trunkMat);
      t.position.set(x, 0.62 * scale, z);
      t.castShadow = true;
      const baseMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.78 });
      const topMat = new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.75 });
      const p1 = new THREE.Mesh(new THREE.SphereGeometry(0.95 * scale, 12, 10), baseMat);
      p1.position.set(x, 1.85 * scale, z);
      p1.castShadow = true;
      const p2 = new THREE.Mesh(new THREE.SphereGeometry(0.72 * scale, 10, 8), topMat);
      p2.position.set(x + 0.45 * scale, 2.15 * scale, z + 0.22 * scale);
      p2.castShadow = true;
      const p3 = new THREE.Mesh(new THREE.SphereGeometry(0.68 * scale, 10, 8), baseMat);
      p3.position.set(x - 0.42 * scale, 2.08 * scale, z - 0.18 * scale);
      p3.castShadow = true;
      this.envGroup.add(t, p1, p2, p3);
    };
    const addRock = (x, z, scale = 1, col = 0x94a3b8) => {
      const r = new THREE.Mesh(new THREE.SphereGeometry(0.65 * scale, 10, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 0.88 }));
      r.scale.set(1.3, 0.7, 1.1);
      r.position.set(x, 0.3 * scale, z);
      r.castShadow = true;
      this.envGroup.add(r);
    };
    const addCozyHill = (x, z, rx, h, rz, col) => {
      const hill = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.88 })
      );
      hill.scale.set(rx, h, rz);
      hill.position.set(x, -0.15, z);
      hill.receiveShadow = true;
      this.envGroup.add(hill);
    };

    if (profile === 'desert') {
      const duneMat = new THREE.MeshStandardMaterial({ color: 0xebc986, roughness: 0.9 });
      [[-18, -15, 7.5, 2.6], [18, -16, 8.2, 2.9], [-20, 15, 6.8, 2.2], [19, 15, 7.4, 2.4], [0, -21, 9.5, 3.0]].forEach(([x, z, r, h]) => {
        const dune = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), duneMat);
        dune.scale.set(r, h, r * 0.75);
        dune.position.set(x, -0.15, z);
        dune.receiveShadow = true;
        this.envGroup.add(dune);
      });
      const cactusMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
      [[-13, -7], [-15, 4], [16, -6], [17, 7], [-9, -14], [11, -14]].forEach(([x, z]) => {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 1.8, 8), cactusMat);
        stem.position.set(x, 0.9, z);
        stem.castShadow = true;
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.8, 7), cactusMat);
        arm.position.set(x + 0.32, 1.1, z);
        arm.rotation.z = -0.6;
        this.envGroup.add(stem, arm);
      });
      [[-11, 8, 1.2], [14, 11, 1.0], [-16, -10, 1.3]].forEach(([x, z, s]) => addRock(x, z, s, 0xd6d3d1));
    } else if (profile === 'mountain') {
      // Cozy stylized rounded mountains + pastel-emerald foothills matching the sunny cartoon UI!
      const snowy = (station?.climate_group === 5) || ((station?.elevation_m || 0) >= 600);
      const peakMat = new THREE.MeshStandardMaterial({ color: 0x6ba38d, roughness: 0.85 });
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72 });
      // Front soft green rolling foothills
      [[-17, -15, 7.5, 3.2, 5.5, 0x56c768], [0, -18, 9.5, 3.8, 6.2, 0x4ade80], [18, -15, 8.0, 3.4, 5.8, 0x56c768]].forEach((a) => addCozyHill(...a));
      // Smooth rounded cartoon mountain peaks behind foothills
      [[-20, -23, 8.2, 9.5], [-7, -26, 10.2, 12.0], [8, -25, 9.2, 10.8], [21, -22, 8.0, 9.2], [-25, -9, 7.2, 7.4], [25, -8, 7.4, 7.8]].forEach(([x, z, r, h]) => {
        const peak = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14, 0, Math.PI * 2, 0, Math.PI / 2), peakMat);
        peak.scale.set(r, h, r * 0.82);
        peak.position.set(x, -0.2, z);
        peak.receiveShadow = true;
        this.envGroup.add(peak);
        if (snowy) {
          const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.28), snowMat);
          cap.scale.set(r * 0.99, h * 1.01, r * 0.81);
          cap.position.set(x, -0.15, z);
          this.envGroup.add(cap);
        }
      });
      [[-15, -10, 1.1], [-12, -13, 1.25], [15, -11, 1.2], [17, -7, 1.0], [-17, 4, 1.15], [16, 7, 1.1]].forEach(([x, z, s]) => addPine(x, z, s));
      [[-13, 5, 1.2], [14, -9, 1.0], [-7, -14, 1.3]].forEach(([x, z, s]) => addRock(x, z, s, 0x94a3b8));
    } else if (profile === 'forest') {
      [[-18, -20, 10, 3.6, 7, 0x62cf6a], [4, -22, 12, 4.2, 7.5, 0x52c45e], [20, -19, 9.5, 3.4, 6.5, 0x62cf6a]].forEach((a) => addCozyHill(...a));
      [[-15, -10, 1.15], [-12, -13, 1.25], [-4, -14, 1.1], [5, -14, 1.2], [15, -11, 1.25], [17, -4, 1.15], [-17, 2, 1.1], [-16, 13, 1.05], [16, 13, 1.15]].forEach(([x, z, s], i) => {
        addLeafTree(x, z, s, i % 2 === 0 ? 0x22c55e : 0x16a34a);
      });
      for (let i = 0; i < 2; i++) {
        this._createFlyingBird(14 + i * 2.5, 7.2 + i * 1.2, 0.28 + i * 0.05, i * 2.1);
      }
    } else if (profile === 'coast_delta') {
      [[-19, -20, 11, 2.8, 7, 0x76de68], [6, -22, 13, 3.2, 8, 0x67d45f], [22, -18, 10, 2.6, 7, 0x76de68]].forEach((a) => addCozyHill(...a));
      [[-14.5, -10.5, 1.1], [-7.5, -10.8, 1.0], [15.5, -9.8, 1.15], [-15.2, 3.5, 1.05], [15.2, 13.0, 1.0]].forEach(([x, z, s]) => addLeafTree(x, z, s, 0x22c55e));
      for (let i = 0; i < 2; i++) {
        this._createFlyingBird(13 + i * 2.2, 6.8 + i * 1.1, 0.25 + i * 0.04, i * 2.4);
      }
    } else {
      [[-18, -20, 11, 2.9, 7, 0x76de68], [8, -22, 12, 3.1, 7.5, 0x67d45f]].forEach((a) => addCozyHill(...a));
      [[-14.5, -10.5, 1.05], [-7.5, -10.8, 0.95], [15.5, -10.5, 1.1], [-15.2, 3.8, 0.95]].forEach(([x, z, s]) => addLeafTree(x, z, s, 0x22c55e));
    }
  }

  _createMiniAnimal(kind) {
    const g = new THREE.Group();
    const isDuck = kind === 'duck' || kind === 'poultry';
    if (isDuck) {
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.8 })
      );
      body.scale.set(1.2, 0.9, 1);
      body.position.y = 0.22;
      body.castShadow = true;
      g.add(body);
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.8 })
      );
      head.position.set(0.2, 0.38, 0);
      g.add(head);
    } else {
      const col = kind === 'pig' ? 0xfda4af : kind === 'goat' || kind === 'sheep' ? 0xf1f5f9 : 0xf8fafc;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.4, 0.38),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 })
      );
      body.position.y = 0.38;
      body.castShadow = true;
      g.add(body);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.26, 0.28),
        new THREE.MeshStandardMaterial({ color: kind === 'dairy_cow' || kind === 'beef_cattle' ? 0x334155 : col, roughness: 0.85 })
      );
      head.position.set(0.38, 0.5, 0);
      head.castShadow = true;
      g.add(head);
    }
    g.userData.phase = Math.random() * 6.28;
    return g;
  }

  _createRealCropCluster(tx, topY, tz, cropId, stage) {
    const group = new THREE.Group();
    group.position.set(tx, topY, tz);
    const s = stage === 'ripe' ? 1.0 : stage === 'flowering' ? 0.78 : stage === 'vegetative' ? 0.54 : 0.28;

    const offsets = [
      [-0.85, -0.85], [0, -0.85], [0.85, -0.85],
      [-0.85, 0], [0, 0], [0.85, 0],
      [-0.85, 0.85], [0, 0.85], [0.85, 0.85],
    ];

    const greenMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.82 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
    const goldMat = new THREE.MeshStandardMaterial({ color: stage === 'ripe' ? 0xfacc15 : 0x84cc16, roughness: 0.78 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });

    offsets.forEach(([ox, oz], idx) => {
      const plant = new THREE.Group();
      plant.position.set(ox, 0, oz);

      if (cropId === 'maize') {
        // Tall corn stalk + broad leaves + yellow cob + top tassel
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.35 * s, 6), greenMat);
        stalk.position.y = 0.68 * s;
        stalk.castShadow = true;
        plant.add(stalk);
        [-1, 1].forEach((side) => {
          const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.45 * s, 0.04, 0.14), leafMat);
          leaf.position.set(side * 0.22 * s, 0.6 * s, 0);
          leaf.rotation.z = side * -0.4;
          plant.add(leaf);
        });
        if (s > 0.5) {
          const cob = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.28 * s, 6), new THREE.MeshStandardMaterial({ color: 0xfacc15 }));
          cob.position.set(0.11, 0.72 * s, 0.06);
          cob.rotation.z = -0.35;
          plant.add(cob);
        }
      } else if (cropId === 'rice' || cropId === 'wheat' || cropId === 'barley' || cropId === 'sorghum' || cropId === 'quinoa') {
        // Slender grass stalks + drooping/spiky grain panicle head
        const h = (cropId === 'sorghum' ? 1.15 : 0.85) * s;
        [-0.08, 0, 0.08].forEach((dx, j) => {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, h, 5), greenMat);
          stem.position.set(dx, h / 2, (j - 1) * 0.06);
          stem.rotation.z = (j - 1) * 0.12;
          plant.add(stem);
          const headCol = cropId === 'sorghum' ? 0xb45309 : (stage === 'ripe' ? 0xfacc15 : 0xa3e635);
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.24 * s, 5), new THREE.MeshStandardMaterial({ color: headCol }));
          ear.position.set(dx * 1.3, h + 0.08 * s, (j - 1) * 0.06);
          ear.rotation.z = cropId === 'rice' ? 0.35 : 0.08;
          plant.add(ear);
        });
      } else if (cropId === 'grape') {
        // Wooden vineyard trellis + vine foliage + purple grape clusters
        if (idx % 3 === 0) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0 * s, 6), woodMat);
          post.position.y = 0.5 * s;
          plant.add(post);
        }
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 * s, 0), leafMat);
        canopy.scale.set(1.3, 0.8, 1.0);
        canopy.position.y = 0.72 * s;
        canopy.castShadow = true;
        plant.add(canopy);
        if (s > 0.5) {
          const grape = new THREE.Mesh(new THREE.SphereGeometry(0.11 * s, 6, 6), new THREE.MeshStandardMaterial({ color: 0x7e22ce }));
          grape.position.set(0.1, 0.5 * s, 0.14);
          plant.add(grape);
        }
      } else if (cropId === 'cacao' || cropId === 'coffee' || cropId === 'olive' || cropId === 'tea') {
        // Woody tree/shrub + distinct fruit pods/cherries/olives
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.55 * s, 6), woodMat);
        trunk.position.y = 0.28 * s;
        plant.add(trunk);
        const crownCol = cropId === 'olive' ? 0x65a30d : cropId === 'tea' ? 0x22c55e : 0x15803d;
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32 * s, 0), new THREE.MeshStandardMaterial({ color: crownCol, roughness: 0.85 }));
        crown.position.y = 0.72 * s;
        crown.castShadow = true;
        plant.add(crown);
        if (s > 0.5 && cropId !== 'tea') {
          const fruitCol = cropId === 'cacao' ? 0xd97706 : cropId === 'coffee' ? 0xdc2626 : 0x365314;
          const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.08 * s, 6, 6), new THREE.MeshStandardMaterial({ color: fruitCol }));
          fruit.position.set(0.18 * s, 0.65 * s, 0.16 * s);
          plant.add(fruit);
        }
      } else if (cropId === 'dragon_fruit') {
        // Concrete post + drooping green cactus arms + magenta dragon fruit
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.85 * s, 6), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
        post.position.y = 0.42 * s;
        plant.add(post);
        const top = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24 * s, 0), new THREE.MeshStandardMaterial({ color: 0x16a34a }));
        top.position.y = 0.85 * s;
        plant.add(top);
        if (s > 0.5) {
          const df = new THREE.Mesh(new THREE.SphereGeometry(0.09 * s, 6, 6), new THREE.MeshStandardMaterial({ color: 0xec4899 }));
          df.position.set(0.2, 0.78 * s, 0.1);
          plant.add(df);
        }
      } else {
        // Bushy crops: Soybean, Potato, Cassava, Cotton
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26 * s, 0), leafMat);
        bush.scale.set(1.15, 0.85, 1.15);
        bush.position.y = 0.24 * s;
        bush.castShadow = true;
        plant.add(bush);
        if (cropId === 'cotton' && s > 0.6) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(0.09 * s, 6, 6), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
          puff.position.set(0, 0.42 * s, 0);
          plant.add(puff);
        }
        if ((cropId === 'potato' || cropId === 'cassava') && s > 0.7) {
          const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 8), woodMat);
          mound.position.y = 0.06;
          plant.add(mound);
        }
      }

      group.add(plant);
    });

    return group;
  }

  _buildFarmer() {
    this.farmer = new THREE.Group();
    this.farmer.position.copy(this.farmerPos);

    const bootMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.85 });
    this.farmerLeftLeg = new THREE.Group();
    this.farmerRightLeg = new THREE.Group();
    [this.farmerLeftLeg, this.farmerRightLeg].forEach((leg, i) => {
      const pant = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.4, 0.16), legMat);
      pant.position.y = -0.2;
      pant.castShadow = true;
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.22), bootMat);
      boot.position.set(0, -0.44, 0.03);
      leg.add(pant, boot);
      leg.position.set(i === 0 ? -0.11 : 0.11, 0.52, 0);
      this.farmer.add(leg);
    });

    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.52, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.8 })
    );
    torso.position.y = 0.8;
    torso.castShadow = true;
    this.farmer.add(torso);

    const armMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
    this.farmerLeftArm = new THREE.Group();
    this.farmerRightArm = new THREE.Group();
    [this.farmerLeftArm, this.farmerRightArm].forEach((arm, i) => {
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.14), armMat);
      sleeve.position.y = -0.18;
      sleeve.castShadow = true;
      arm.add(sleeve);
      arm.position.set(i === 0 ? -0.3 : 0.3, 1.0, 0);
      this.farmer.add(arm);
    });

    this.farmerBucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.11, 0.24, 10),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.3, roughness: 0.4 })
    );
    this.farmerBucket.position.set(0, -0.44, 0.08);
    this.farmerBucket.visible = false;
    this.farmerRightArm.add(this.farmerBucket);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.75 })
    );
    head.position.y = 1.24;
    head.castShadow = true;
    this.farmer.add(head);

    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.44, 0.06, 16),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.85 })
    );
    brim.position.y = 1.4;
    brim.castShadow = true;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.25, 0.2, 14),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.85 })
    );
    crown.position.y = 1.5;
    crown.castShadow = true;
    this.farmer.add(brim, crown);

    this.farmer.visible = false;
    this.scene.add(this.farmer);
  }

  moveFarmerTo(x, z, onArrive = null) {
    const clampedX = Math.max(-16, Math.min(16, x));
    const clampedZ = Math.max(-12, Math.min(7.2, z));
    this.targetRing.position.set(clampedX, 0.08, clampedZ);
    this.targetRingMat.opacity = 0.85;
    if (onArrive) onArrive();
  }

  _rebuildGrid() {
    if (!this.farm) return;
    this._disposeGroup(this.gridGroup);
    this.clickables = this.clickables.filter((m) => !m.userData || m.userData.kind !== 'tile');
    this.tileMeshes = [];

    if (this.barnCoolerGroup) {
      this.barnCoolerGroup.visible = Boolean(this.farm.barnUpgrades?.hasCooler);
    }

    const grid = this.farm.grid;
    const cols = 3;
    const step = 3.55;
    const tileSize = 3.2;
    const startX = -step;
    const startZ = -step;

    // Unified raised warm earth bed under all 3x3 plots (matches cozy stylized farm reference)
    const earthBed = new THREE.Mesh(
      new THREE.BoxGeometry(11.6, 0.16, 11.6),
      new THREE.MeshStandardMaterial({ color: 0xa4642c, roughness: 0.9 })
    );
    earthBed.position.set(0, 0.08, 0);
    earthBed.receiveShadow = true;
    earthBed.castShadow = true;
    this.gridGroup.add(earthBed);

    // Visible 3D Protective Levee Wall around all 9 plots when player builds 🛡️ Bờ bao!
    if (this.farm.farmUpgrades?.hasLevee) {
      const leveeMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
      const leveeCapMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });
      [[0, -5.95, 12.2, 0.34], [0, 5.95, 12.2, 0.34], [-5.95, 0, 0.34, 11.6], [5.95, 0, 0.34, 11.6]].forEach(([lx, lz, lw, ld]) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.42, ld), leveeMat);
        wall.position.set(lx, 0.21, lz);
        wall.castShadow = true;
        wall.receiveShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(lw * 0.96, 0.07, ld * 0.96), leveeCapMat);
        cap.position.set(lx, 0.44, lz);
        this.gridGroup.add(wall, cap);
      });
    }

    const rimMat = new THREE.MeshStandardMaterial({ color: 0x3ecf5e, roughness: 0.82 });
    const strawMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.9 });

    // Compute farm-wide blurred NDVI for coarse MODIS 250m / POWER 50km mode
    const plantedTiles = grid.filter((t) => Boolean(t.cropId));
    const coarseAvgNdvi = plantedTiles.length
      ? plantedTiles.reduce((s, t) => s + (t.moisture < 34 || t.pestWarning ? 0.3 : t.stage === 'sprouting' ? 0.45 : t.stage === 'vegetative' ? 0.65 : 0.82), 0) / grid.length + 0.22
      : 0.28;
    const coarseNdviCol = coarseAvgNdvi >= 0.62 ? 0x4ade80 : coarseAvgNdvi >= 0.42 ? 0x84cc16 : 0xcbd5a0;
    const smapSurfPct = Math.round((this.farm.lastObs.gwettop || 0.5) * 100);

    grid.forEach((tile, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const tx = startX + c * step;
      const tz = startZ + r * step;

      const hOffset = Math.min(0.24, (tile.slopeDeg || 0) * 0.025);
      const tileHeight = 0.24 + hOffset;

      let baseCol = 0xdbeafe;
      if (this.viewOverlay === 'ndvi') {
        if (this.resLevel !== 3) {
          // Coarse MODIS 250m / POWER 50km blurs all 9 plots into one pixel!
          baseCol = coarseNdviCol;
        } else {
          // Sharp HLS 30m reveals individual plot stress, pest spots, or lush growth
          if (!tile.cropId) baseCol = 0xd6b88d;
          else if (tile.moisture < 35 || tile.pestWarning) baseCol = 0xeab308;
          else if (tile.stage === 'sprouting') baseCol = 0xa3e635;
          else if (tile.stage === 'vegetative') baseCol = 0x4ade80;
          else baseCol = 0x16a34a;
        }
      } else if (this.viewOverlay === 'smap') {
        // SMAP L3 only sees top 5cm unless Ground-Truthed to reveal true root moisture!
        const shownMoist = tile.groundTruthDaysLeft > 0 ? tile.moisture : smapSurfPct;
        baseCol = shownMoist < 38 ? 0xfbbf24 : shownMoist > 76 ? 0x38bdf8 : 0x86efac;
      } else if (this.viewOverlay === 'gpm') {
        baseCol = this.farm.lastObs.rainMm > 15 ? 0x60a5fa : 0xbae6fd;
      } else if (this.viewOverlay === 'thermal') {
        baseCol = this.farm.lastObs.thi >= 80 ? 0xf87171 : 0x86efac;
      } else {
        baseCol = tile.cropId ? 0x93dcff : 0xbce8ff;
      }

      // Cozy emerald grass rim framing each plot (matches reference artwork)
      const rimBox = new THREE.Mesh(new THREE.BoxGeometry(tileSize + 0.16, tileHeight * 0.85, tileSize + 0.16), rimMat);
      rimBox.position.set(tx, (tileHeight * 0.85) / 2 + 0.04, tz);
      rimBox.receiveShadow = true;
      this.gridGroup.add(rimBox);

      const mat = new THREE.MeshStandardMaterial({ color: baseCol, roughness: this.viewOverlay === 'natural' ? 0.35 : 0.85 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(tileSize - 0.04, tileHeight, tileSize - 0.04), mat);
      box.position.set(tx, tileHeight / 2 + 0.04, tz);
      box.castShadow = true;
      box.receiveShadow = true;
      box.userData = { kind: 'tile', idx, tx, tz, topY: tileHeight + 0.04 };
      this.gridGroup.add(box);
      this.clickables.push(box);
      this.tileMeshes.push(box);

      // Visible 3D Golden Straw Mulch rows when player builds 🌾 Phủ rơm!
      if (this.farm.farmUpgrades?.hasMulch && this.viewOverlay === 'natural') {
        [-0.95, 0, 0.95].forEach((mz) => {
          const straw = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.04, 0.28), strawMat);
          straw.position.set(tx, tileHeight + 0.055, tz + mz);
          this.gridGroup.add(straw);
        });
      }

      if (idx === this.selectedIdx) {
        const selRing = new THREE.Mesh(
          new THREE.RingGeometry(1.56, 1.76, 4),
          new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide })
        );
        selRing.rotation.x = -Math.PI / 2;
        selRing.rotation.z = Math.PI / 4;
        selRing.position.set(tx, tileHeight + 0.07, tz);
        this.gridGroup.add(selRing);
      }

      if (tile.cropId) {
        this.gridGroup.add(this._createRealCropCluster(tx, tileHeight, tz, tile.cropId, tile.stage));
      }

      if (tile.flowerId) {
        const flCol = tile.flowerId === 'marigold' ? 0xf97316 : tile.flowerId === 'sunflower' ? 0xfacc15 : 0xf472b6;
        [-1.1, -0.4, 0.4, 1.1].forEach((fx) => {
          const fl = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 7, 7),
            new THREE.MeshStandardMaterial({ color: flCol, roughness: 0.7 })
          );
          fl.position.set(tx + fx, tileHeight + 0.18, tz + 1.32);
          this.gridGroup.add(fl);
        });
      }

      if (tile.hasDrip) {
        const pipe = new THREE.Mesh(
          new THREE.BoxGeometry(2.9, 0.06, 0.1),
          new THREE.MeshStandardMaterial({ color: 0x0284c7 })
        );
        pipe.position.set(tx, tileHeight + 0.04, tz);
        this.gridGroup.add(pipe);
      }
      if (tile.hasLevee) {
        const levee = new THREE.Mesh(
          new THREE.BoxGeometry(tileSize, 0.16, 0.18),
          new THREE.MeshStandardMaterial({ color: 0x15803d })
        );
        levee.position.set(tx, tileHeight + 0.08, tz + tileSize / 2 - 0.1);
        this.gridGroup.add(levee);
      }
    });

    // Rebuild Built Livestock Barns & Animals (toggle inside barn vs outside pasture)
    while (this.barnAnimalsGroup.children.length) {
      this.barnAnimalsGroup.remove(this.barnAnimalsGroup.children[0]);
    }
    this.animalEntries = [];

    const builtBarns = this.farm.barns || [];
    const mainAnimals = builtBarns.slice(0, 3).map((b) => b.livestockId);
    mainAnimals.forEach((lid, i) => {
      const a = this._createMiniAnimal(lid);
      const homePos = new THREE.Vector3(9.2 + i * 0.9, 0, -1.6 + (i % 2) * 0.6);
      const pasturePos = new THREE.Vector3(9.0 + i * 1.1, 0.2, 2.2 + (i % 2) * 1.4);
      a.position.copy(this.animalsOutside ? pasturePos : homePos);
      this.barnAnimalsGroup.add(a);
      this.animalEntries.push({ mesh: a, homePos, pasturePos });
    });

    const extraSlots = [
      [13.8, -3.5],
      [13.8, 0.1],
      [7.4, -6.8],
      [11.2, -6.8],
      [13.8, 3.8],
    ];
    builtBarns.slice(1, 6).forEach((b, idx) => {
      const [bx, bz] = extraSlots[idx];
      const coop = new THREE.Group();
      coop.position.set(bx, 0, bz);
      const wallCol = b.livestockId === 'duck' ? 0xf59e0b : 0x991b1b;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 1.35, 1.8),
        new THREE.MeshStandardMaterial({ color: wallCol, roughness: 0.85 })
      );
      body.position.y = 0.68;
      body.castShadow = true;
      body.receiveShadow = true;
      body.userData = { kind: 'barn' };
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(1.7, 0.95, 4),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.78 })
      );
      roof.position.y = 1.82;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      roof.userData = { kind: 'barn' };
      coop.add(body, roof);
      this.clickables.push(body, roof);
      this.gridGroup.add(coop);

      const animal = this._createMiniAnimal(b.livestockId);
      const homePos = new THREE.Vector3(bx, 0, bz + 1.35);
      const pasturePos = new THREE.Vector3(9.4 + (idx % 2) * 1.6, 0.2, 3.6 + (idx % 3) * 0.9);
      animal.position.copy(this.animalsOutside ? pasturePos : homePos);
      this.barnAnimalsGroup.add(animal);
      this.animalEntries.push({ mesh: animal, homePos, pasturePos });
    });

    // Rebuild 3D meadow flower patches planted on open grass outside the 9-plot field
    if (this.meadowFlowersGroup) {
      this._disposeGroup(this.meadowFlowersGroup);
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });
      const centerMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
      (this.farm.meadowFlowers || []).forEach((mf) => {
        const patch = new THREE.Group();
        patch.position.set(mf.x, 0, mf.z);
        const petalCol = mf.flowerId === 'marigold' ? 0xf97316 : mf.flowerId === 'sunflower' ? 0xfacc15 : 0xec4899;
        const petalMat = new THREE.MeshStandardMaterial({ color: petalCol, roughness: 0.65 });
        const offsets = [[0, 0], [-0.45, 0.3], [0.42, 0.28], [-0.3, -0.38], [0.35, -0.32]];
        offsets.forEach(([ox, oz], k) => {
          const h = mf.flowerId === 'sunflower' ? 0.68 : 0.38 + (k % 2) * 0.08;
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, h, 6), stemMat);
          stem.position.set(ox, h / 2, oz);
          patch.add(stem);
          const bloom = new THREE.Mesh(new THREE.SphereGeometry(mf.flowerId === 'sunflower' ? 0.19 : 0.14, 8, 8), petalMat);
          bloom.scale.set(1.15, 0.75, 1.15);
          bloom.position.set(ox, h + 0.04, oz);
          bloom.castShadow = true;
          patch.add(bloom);
          if (mf.flowerId === 'sunflower') {
            const core = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), centerMat);
            core.position.set(ox, h + 0.08, oz);
            patch.add(core);
          }
        });
        this.meadowFlowersGroup.add(patch);
      });
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(320, rect.width);
    const h = Math.max(360, rect.height);
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setState({ farm, profiles, selectedTileIdx, lang, viewOverlay, resLevel, gameHour }) {
    this.farm = farm;
    this.profiles = profiles;
    this.selectedIdx = selectedTileIdx;
    this.lang = lang || 'en';
    if (viewOverlay) this.viewOverlay = viewOverlay;
    if (resLevel) this.resLevel = resLevel;
    if (typeof gameHour === 'number') this.gameHour = gameHour;

    if (farm) {
      this._rebuildEnvironment(farm.station);
      this._rebuildPastureBiome(farm.station);
      this._rebuildScaleProps(farm.scaleMode || 'commercial');
      const stateKey = [
        farm.dateStr,
        selectedTileIdx,
        this.viewOverlay,
        this.resLevel,
        (farm.meadowFlowers || []).length,
        farm.farmUpgrades?.hasMulch ? 1 : 0,
        farm.farmUpgrades?.hasLevee ? 1 : 0,
        farm.barnUpgrades?.hasCooler ? 1 : 0,
        (farm.barns || []).map((b) => `${b.livestockId}:${b.hasCooler ? 1 : 0}`).join(','),
        farm.grid.map((t) => `${t.cropId || ''}${t.stage}${Math.round(t.moisture)}${t.groundTruthDaysLeft > 0 ? 1 : 0}${t.pestWarning ? 1 : 0}${t.flowerId || ''}${t.hasDrip ? 1 : 0}${t.hasLevee ? 1 : 0}`).join('|'),
      ].join('::');
      if (stateKey !== this._lastStateKey) {
        this._lastStateKey = stateKey;
        this._rebuildGrid();
      }
    }
  }

  spawnPopupOnTile(tileIdx, text, color = '#15803d') {
    const r = Math.floor(tileIdx / 3);
    const c = tileIdx % 3;
    const tx = -3.55 + c * 3.55;
    const tz = -3.55 + r * 3.55;
    this.spawnPopupAtWorld(tx, 1.5, tz, text, color);
  }

  spawnPopupAtWorld(x, y, z, text, color = '#15803d') {
    if (!this._popupLayer) return;
    const el = document.createElement('div');
    el.className = 'farm3d-popup';
    el.textContent = text;
    el.style.color = color;
    this._popupLayer.appendChild(el);
    this.popups.push({ pos: new THREE.Vector3(x, y, z), el, life: 0, maxLife: 75 });
  }

  setAnimalsOutside(flag) {
    this.animalsOutside = Boolean(flag);
    this.spawnPopupAtWorld(
      10.2,
      2.6,
      -2.0,
      this.animalsOutside
        ? (this.lang === 'vi' ? '🐾 Ra bãi cỏ ăn!' : '🐾 Out to pasture!')
        : (this.lang === 'vi' ? '🏠 Về chuồng nghỉ!' : '🏠 Back inside barn!'),
      '#0284c7'
    );
  }

  _getRayHits(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.intersectObjects(this.clickables, false);
  }

  _bindEvents() {
    let pointerDown = false;
    let isDragging = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2 && e.button !== 1) return;
      pointerDown = true;
      isDragging = e.button === 2 || e.button === 1;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!pointerDown) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (!isDragging && Math.hypot(e.clientX - downX, e.clientY - downY) >= 6) {
        isDragging = true;
      }
      if (isDragging) {
        lastX = e.clientX;
        lastY = e.clientY;
        this.camYaw -= dx * 0.007;
        this.camPitch = Math.max(0.28, Math.min(1.28, this.camPitch + dy * 0.006));
        this._updateCamera();
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!pointerDown) return;
      const wasDrag = isDragging;
      pointerDown = false;
      isDragging = false;
      if (wasDrag || e.button !== 0) return;

      const hits = this._getRayHits(e.clientX, e.clientY);
      if (!hits.length) return;
      const hit = hits[0];
      const data = hit.object.userData || {};

      if (data.kind === 'tile') {
        this.moveFarmerTo(data.tx, data.tz);
        if (this.onSelectTile) this.onSelectTile(data.idx);
      } else if (data.kind === 'barn') {
        this.moveFarmerTo(8.2, -1.6, () => {
          if (this.onClickBarn) {
            this.onClickBarn(this.animalsOutside);
          } else {
            this.setAnimalsOutside(!this.animalsOutside);
          }
        });
      } else if (data.kind === 'house') {
        // Clicking the farmhouse never triggers meadow flower planting!
        this.spawnPopupAtWorld(-8.8, 3.8, -3.4, this.lang === 'vi' ? '🏠 Nhà nông trại SIRIUS' : '🏠 SIRIUS Farmhouse', '#ea580c');
      } else if (data.kind === 'pasture') {
        this.moveFarmerTo(hit.point.x, hit.point.z, () => {
          if (this.onClickPasture) this.onClickPasture(data.biome);
        });
      } else {
        this.moveFarmerTo(hit.point.x, hit.point.z);
        const gx = hit.point.x;
        const gz = hit.point.z;
        const outsideField = Math.abs(gx) > 6.0 || Math.abs(gz) > 6.0;
        const inHouseFootprint = gx >= -11.4 && gx <= -6.2 && gz >= -5.6 && gz <= -0.8;
        const inBarnFootprint = gx >= 6.2 && gx <= 11.4 && gz >= -5.6 && gz <= 0.6;
        const inRiver = gz > 7.2 && gz < 11.8;
        const inBounds = Math.abs(gx) <= 15.5 && gz >= -11.5 && gz <= 14.5;
        if (data.kind === 'ground' && outsideField && !inHouseFootprint && !inBarnFootprint && !inRiver && inBounds && this.onClickMeadow) {
          this.onClickMeadow(Number(gx.toFixed(1)), Number(gz.toFixed(1)), e.clientX, e.clientY);
        }
      }
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (pointerDown) return;
      const rect = this.canvas.getBoundingClientRect();
      const hits = this._getRayHits(e.clientX, e.clientY);
      const hit = hits[0];
      const data = hit?.object?.userData || {};
      const nextIdx = data.kind === 'tile' ? data.idx : -1;
      this.hoverIdx = nextIdx;
      const interactive = ['tile', 'pasture', 'barn'].includes(data.kind);
      this.canvas.style.cursor = interactive ? 'pointer' : 'grab';
      if (this.onHoverTile) {
        this.onHoverTile(nextIdx, e.clientX - rect.left, e.clientY - rect.top);
      }
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.hoverIdx = -1;
      if (this.onHoverTile) this.onHoverTile(-1, 0, 0);
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camDist = Math.max(12, Math.min(36, this.camDist + e.deltaY * 0.015));
        this._updateCamera();
      },
      { passive: false }
    );

    window.addEventListener('resize', () => this.resize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.canvas.parentElement);
    }
  }

  _updateThemeLighting() {
    const isNight = document.documentElement.getAttribute('data-theme') === 'night';
    const targetSun = isNight ? 0 : 1;
    this._sunFactor = (this._sunFactor ?? 1) + (targetSun - (this._sunFactor ?? 1)) * 0.08;
    const sunFactor = this._sunFactor;

    const rainMm = this.farm?.lastObs?.rainMm ?? 0;
    const t2m = this.farm?.lastObs?.t2m ?? 25;
    const stormFactor = rainMm >= 25 ? Math.min(0.65, (rainMm - 20) / 50) : 0;
    const frostFactor = t2m <= 2 ? Math.min(0.7, (3 - t2m) / 6) : 0;

    this.hemiLight.color.lerpColors(this._colNightHemi, this._colDayHemi, sunFactor);
    this.hemiLight.groundColor.lerpColors(this._colNightHemiG, this._colDayHemiG, sunFactor);
    this.hemiLight.intensity = (0.56 + sunFactor * 0.42) * (1 - stormFactor * 0.25);

    this.dirLight.color.lerpColors(this._colNightLight, this._colDayLight, sunFactor);
    this.dirLight.intensity = (0.62 + sunFactor * 0.72) * (1 - stormFactor * 0.35);
    this.dirLight.position.set(isNight ? 12 : -10, isNight ? 18 : 22, 14);

    const dayCol = this._biomeGroundColor || this._colDayGround;
    this.groundMat.color.lerpColors(this._colNightGround, dayCol, sunFactor);
    if (frostFactor > 0) this.groundMat.color.lerp(this._colFrostGround, frostFactor * 0.55);

    this.scene.fog.color.lerpColors(this._colNightFog, this._colDayFog, sunFactor);
    if (stormFactor > 0) this.scene.fog.color.lerp(this._colStormFog, stormFactor);

    this.windowMat.emissiveIntensity = 0.1 + (1 - sunFactor) * 1.15;
  }

  _stepFarmer(dt) {
    if (this.farmerCarryWater > 0) {
      this.farmerCarryWater = Math.max(0, this.farmerCarryWater - dt);
      this.farmerBucket.visible = true;
    } else {
      this.farmerBucket.visible = false;
    }

    if (this.targetRingMat.opacity > 0) {
      this.targetRingMat.opacity = Math.max(0, this.targetRingMat.opacity - dt * 0.9);
    }

    if (!this.farmerTarget) {
      this.farmerLeftLeg.rotation.x *= 0.82;
      this.farmerRightLeg.rotation.x *= 0.82;
      this.farmerLeftArm.rotation.x *= 0.82;
      this.farmerRightArm.rotation.x *= 0.82;
      this.farmer.position.y = 0;
      return;
    }

    const dx = this.farmerTarget.x - this.farmerPos.x;
    const dz = this.farmerTarget.z - this.farmerPos.z;
    const dist = Math.hypot(dx, dz);
    const speed = 7.4;

    if (dist < 0.15) {
      this.farmerPos.copy(this.farmerTarget);
      this.farmer.position.set(this.farmerPos.x, 0, this.farmerPos.z);
      const cb = this.farmerCallback;
      this.farmerTarget = null;
      this.farmerCallback = null;
      if (cb) cb();
      return;
    }

    const stepDist = Math.min(dist, speed * dt);
    this.farmerPos.x += (dx / dist) * stepDist;
    this.farmerPos.z += (dz / dist) * stepDist;
    this.farmer.position.set(this.farmerPos.x, Math.abs(Math.sin(this.time * 14)) * 0.08, this.farmerPos.z);
    this.farmer.rotation.y = Math.atan2(dx, dz);

    const swing = Math.sin(this.time * 14) * 0.65;
    this.farmerLeftLeg.rotation.x = swing;
    this.farmerRightLeg.rotation.x = -swing;
    this.farmerLeftArm.rotation.x = -swing * 0.8;
    this.farmerRightArm.rotation.x = swing * 0.8;
  }

  _updatePopups(dt) {
    if (!this._popupLayer || !this.width) return;
    const v = new THREE.Vector3();
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life += dt * 60;
      p.pos.y += dt * 0.9;
      v.copy(p.pos).project(this.camera);
      const sx = (v.x * 0.5 + 0.5) * this.width;
      const sy = (-v.y * 0.5 + 0.5) * this.height;
      p.el.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      p.el.style.opacity = String(Math.max(0, 1 - p.life / p.maxLife));
      if (p.life >= p.maxLife) {
        p.el.remove();
        this.popups.splice(i, 1);
      }
    }
  }

  _loop() {
    if (this._isDisposed) return;
    // Pause 3D WebGL rendering when tab is inactive or Farm screen is hidden (eliminates background lag!)
    const farmScreen = document.getElementById('screen-farm');
    if (document.hidden || (farmScreen && farmScreen.classList.contains('hidden'))) {
      this._lastTs = performance.now();
      setTimeout(() => requestAnimationFrame(() => this._loop()), 220);
      return;
    }
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastTs) / 1000);
    this._lastTs = now;
    this.time += dt;

    this._updateThemeLighting();
    this._stepFarmer(dt);

    this.riverWater.position.y = 0.03 + Math.sin(this.time * 2.4) * 0.02;
    if (this.barnCoolerGroup?.visible && this.barnFanBlades) {
      this.barnFanBlades.rotation.y += dt * 7.5;
    }
    if (this.satDishGroup) {
      this.satDishGroup.rotation.y += dt * 0.55;
    }
    if (this.tankWaterMesh) {
      const tankPct = this.farm ? this.farm.waterTankPct : 75;
      const frac = Math.max(0.03, Math.min(1, tankPct / 100));
      this.tankWaterMesh.scale.y = frac;
      this.tankWaterMesh.position.y = 1.66 + (2.25 * frac) / 2;
    }
    if (this.riverAlertMat) this.riverAlertMat.opacity = 0;

    const rainMm = this.farm?.lastObs?.rainMm ?? 0;
    const t2m = this.farm?.lastObs?.t2m ?? 25;

    if (rainMm > 2 && t2m > 2) {
      this.rainParticles.visible = true;
      const spd = rainMm >= 30 ? 21 : 14;
      const posAttr = this.rainParticles.geometry.getAttribute('position');
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * spd;
        let x = posAttr.getX(i) + dt * (rainMm >= 30 ? 2.5 : 0.8);
        if (y < 0) y = 14;
        if (x > 16) x = -16;
        posAttr.setY(i, y);
        posAttr.setX(i, x);
      }
      posAttr.needsUpdate = true;
    } else {
      this.rainParticles.visible = false;
    }

    if (t2m <= 2) {
      this.snowParticles.visible = true;
      const posAttr = this.snowParticles.geometry.getAttribute('position');
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * 2.4;
        let x = posAttr.getX(i) + Math.sin(this.time * 1.6 + i) * dt * 0.7;
        if (y < 0) y = 14;
        posAttr.setY(i, y);
        posAttr.setX(i, x);
      }
      posAttr.needsUpdate = true;
    } else {
      this.snowParticles.visible = false;
    }

    // Smoothly animate barn animals between inside-barn and pasture
    this.animalEntries.forEach(({ mesh, homePos, pasturePos }) => {
      const target = this.animalsOutside ? pasturePos : homePos;
      mesh.position.x += (target.x - mesh.position.x) * Math.min(1, dt * 3.5);
      mesh.position.z += (target.z - mesh.position.z) * Math.min(1, dt * 3.5);
      const ph = mesh.userData.phase || 0;
      mesh.position.y = target.y + Math.max(0, Math.sin(this.time * 3 + ph) * 0.04);
    });

    // Occasional 1-2 birds gliding peacefully across the sky (visible ~9s every ~45s)
    if (this.flyingBirds && this.flyingBirds.length) {
      const cycle = this.time % 45;
      const isFlyWindow = cycle < 9;
      this.flyingBirds.forEach((b, idx) => {
        b.visible = isFlyWindow;
        if (!isFlyWindow) return;
        const d = b.userData;
        const t = cycle / 9;
        const nx = -22 + t * 44 + idx * 1.8;
        const nz = -8 + idx * 2.2 + Math.sin(t * Math.PI) * 3;
        b.position.set(nx, d.height + Math.sin(this.time * 2 + d.phase) * 0.25, nz);
        b.rotation.y = Math.PI / 2;
        const flap = Math.sin(this.time * 8 + d.phase) * 0.5;
        d.leftWing.rotation.z = flap;
        d.rightWing.rotation.z = -flap;
      });
    }

    // Gently drift horizon mist sprites
    if (this.mistSprites) {
      this.mistSprites.forEach((sp) => {
        const a = sp.userData.baseAng + this.time * sp.userData.spd;
        sp.position.x = Math.cos(a) * sp.userData.rad;
        sp.position.z = Math.sin(a) * sp.userData.rad;
      });
    }

    this.renderer.render(this.scene, this.camera);
    this._updatePopups(dt);

    requestAnimationFrame(() => this._loop());
  }
}
