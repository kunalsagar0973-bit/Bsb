import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { geoBounds, geoCentroid, geoContains, geoEquirectangular, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import worldAtlasRaw from 'world-atlas/countries-110m.json';
import { Globe, Minus, Plus, RotateCcw, Search, X } from 'lucide-react';
import {
  GLOBAL_DATA_ROUTES,
  GLOBAL_HUBS,
  INDIA_CENTER,
  INDIA_SUBDIVISIONS,
  WORLD_DEFAULT_CENTER,
  type IndiaSubdivision,
} from '../shared/geo-data';

const EARTH_RADIUS = 1.0;
const WORLD_DIST = 2.95;
const INDIA_DIST = 1.48;
const COUNTRY_DIST = 1.85;
const MIN_DIST = 1.24;
const MAX_DIST = 4.6;
const PACKETS_PER_ROUTE = 4;

interface CountryRecord {
  id: string;
  name: string;
  feature: Feature<Geometry, { name?: string }>;
  centroid: [number, number]; // [lon, lat]
  bounds: [[number, number], [number, number]]; // [[minLon, minLat], [maxLon, maxLat]]
}

interface NetworkGlobeProps {
  activeRouteId?: string | null;
  onSelectRoute?: (routeId: string | null) => void;
  onSelectCountry?: (countryName: string | null) => void;
}

// Module-scope reusable scratch objects (zero per-frame GC allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _vNorm = new THREE.Vector3();
const _vCamDir = new THREE.Vector3();
const _vGoal = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

function latLonToVec3(lat: number, lon: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  out.set(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
  return out;
}

function vec3ToLatLon(v: THREE.Vector3): [number, number] {
  const n = _vNorm.copy(v).normalize();
  const lat = 90 - Math.acos(THREE.MathUtils.clamp(n.y, -1, 1)) * (180 / Math.PI);
  let theta = Math.atan2(n.z, -n.x);
  if (theta < 0) theta += Math.PI * 2;
  const lon = theta * (180 / Math.PI) - 180;
  return [lat, lon];
}

function parseCountries(): { collection: FeatureCollection<Geometry, { name?: string }>; records: CountryRecord[] } {
  const topology = worldAtlasRaw as unknown as Topology<{ countries: GeometryCollection<{ name?: string }> }>;
  const collection = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name?: string }>;
  const records: CountryRecord[] = [];
  for (const f of collection.features) {
    const name = String(f.properties?.name ?? '').trim();
    if (!name) continue;
    const centroid = geoCentroid(f);
    if (!Number.isFinite(centroid[0]) || !Number.isFinite(centroid[1])) continue;
    const bounds = geoBounds(f);
    records.push({
      id: String(f.id ?? name),
      name,
      feature: f,
      centroid: [centroid[0], centroid[1]],
      bounds,
    });
  }
  records.sort((a, b) => a.name.localeCompare(b.name));
  return { collection, records };
}

function createEarthTextures(
  collection: FeatureCollection<Geometry, { name?: string }>,
  width: number,
  height: number,
): { colorMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = Math.floor(width / 2);
  roughCanvas.height = Math.floor(height / 2);
  const rctx = roughCanvas.getContext('2d')!;

  // Deep obsidian-slate ocean gradient
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0, '#0b0e16');
  oceanGrad.addColorStop(0.25, '#07090f');
  oceanGrad.addColorStop(0.5, '#06070c');
  oceanGrad.addColorStop(0.75, '#07090f');
  oceanGrad.addColorStop(1, '#0b0e16');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Sleek ocean roughness (lower = subtler specular sheen)
  rctx.fillStyle = 'rgb(112,112,112)';
  rctx.fillRect(0, 0, roughCanvas.width, roughCanvas.height);

  // Subtle equirectangular lat/lon graticule on ocean
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.055)';
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = ((lon + 180) / 360) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const projection = geoEquirectangular().fitSize([width, height], { type: 'Sphere' });
  const path = geoPath(projection, ctx);

  const rProj = geoEquirectangular().fitSize([roughCanvas.width, roughCanvas.height], { type: 'Sphere' });
  const rPath = geoPath(rProj, rctx);

  // Land masses & borders
  for (const f of collection.features) {
    const isIndia = f.properties?.name === 'India' || String(f.id) === '356';
    ctx.beginPath();
    path(f);
    ctx.fillStyle = isIndia ? '#2b3242' : '#1b1f29';
    ctx.fill();
    ctx.strokeStyle = isIndia ? 'rgba(226, 232, 240, 0.55)' : 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = isIndia ? 1.25 : 0.7;
    ctx.stroke();

    rctx.beginPath();
    rPath(f);
    rctx.fillStyle = 'rgb(220,220,220)';
    rctx.fill();
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.ClampToEdgeWrapping;
  colorMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.needsUpdate = true;

  return { colorMap, roughnessMap };
}

function buildBorderLineSegments(
  features: Feature<Geometry, { name?: string }>[],
  radius: number,
  color: number,
  opacity: number,
): THREE.LineSegments {
  const positions: number[] = [];
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();

  const pushRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i]!;
      const b = ring[i + 1]!;
      // Skip antimeridian wrap artifacts
      if (Math.abs(a[0]! - b[0]!) > 120) continue;
      latLonToVec3(a[1]!, a[0]!, radius, p0);
      latLonToVec3(b[1]!, b[0]!, radius, p1);
      positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  };

  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon') {
      for (const ring of g.coordinates) pushRing(ring);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates) {
        for (const ring of poly) pushRing(ring);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineSegments(geometry, material);
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const str = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    ).toLowerCase();
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen|angle.*basic/.test(str);
  } catch {
    return false;
  }
}

export function NetworkGlobe({ activeRouteId = null, onSelectRoute, onSelectCountry }: NetworkGlobeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoverBadgeRef = useRef<HTMLDivElement | null>(null);
  const stateLabelRefs = useRef<Array<HTMLDivElement | null>>([]);
  const hubLabelRefs = useRef<Array<HTMLDivElement | null>>([]);

  const parsed = useMemo(() => parseCountries(), []);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [hoveredCountryName, setHoveredCountryName] = useState<string | null>(null);
  const [selectedSubdivision, setSelectedSubdivision] = useState<IndiaSubdivision | null>(null);
  const [showIndiaDrawer, setShowIndiaDrawer] = useState(false);
  const [indiaFilter, setIndiaFilter] = useState<'all' | 'state' | 'ut'>('all');
  const [countrySearch, setCountrySearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [zoomedOnIndia, setZoomedOnIndia] = useState(false);

  const selectedCountryRef = useRef<string | null>(null);
  selectedCountryRef.current = selectedCountry;
  const activeRouteRef = useRef<string | null>(activeRouteId);
  activeRouteRef.current = activeRouteId;
  const zoomedIndiaRef = useRef(false);

  const cameraApiRef = useRef<{
    focusLatLon: (lat: number, lon: number, dist: number) => void;
    zoomBy: (factor: number) => void;
    resetWorld: () => void;
  } | null>(null);

  const searchMatches = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return parsed.records.filter((r) =>
      ['India', 'United States of America', 'Saudi Arabia', 'Japan', 'United Kingdom', 'United Arab Emirates', 'Pakistan', 'Germany'].includes(r.name),
    );
    return parsed.records.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 12);
  }, [countrySearch, parsed.records]);

  const filteredSubdivisions = useMemo(() => {
    if (indiaFilter === 'all') return INDIA_SUBDIVISIONS;
    return INDIA_SUBDIVISIONS.filter((s) => s.type === indiaFilter);
  }, [indiaFilter]);

  const handleFocusCountry = (name: string) => {
    const rec = parsed.records.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (!rec) return;
    setSelectedCountry(rec.name);
    setSelectedSubdivision(null);
    setCountrySearch('');
    setSearchOpen(false);
    onSelectCountry?.(rec.name);
    if (rec.name === 'India') {
      setShowIndiaDrawer(true);
      cameraApiRef.current?.focusLatLon(INDIA_CENTER.lat, INDIA_CENTER.lon, INDIA_DIST);
    } else {
      setShowIndiaDrawer(false);
      // Handle antimeridian countries like USA/Fiji/Russia with hub fallback
      const hub = GLOBAL_HUBS.find((h) => h.atlasName === rec.name);
      const lat = hub ? hub.lat : rec.centroid[1];
      const lon = hub ? hub.lon : rec.centroid[0];
      cameraApiRef.current?.focusLatLon(lat, lon, COUNTRY_DIST);
    }
  };

  const handleFocusIndia = () => {
    setSelectedCountry('India');
    setSelectedSubdivision(null);
    setShowIndiaDrawer(true);
    onSelectCountry?.('India');
    onSelectRoute?.(null);
    cameraApiRef.current?.focusLatLon(INDIA_CENTER.lat, INDIA_CENTER.lon, INDIA_DIST);
  };

  const handleFocusSubdivision = (sub: IndiaSubdivision) => {
    setSelectedCountry('India');
    setSelectedSubdivision(sub);
    cameraApiRef.current?.focusLatLon(sub.lat, sub.lon, 1.32);
  };

  const handleResetWorld = () => {
    setSelectedCountry(null);
    setSelectedSubdivision(null);
    setShowIndiaDrawer(false);
    onSelectCountry?.(null);
    onSelectRoute?.(null);
    cameraApiRef.current?.resetWorld();
  };

  // Focus midpoint when parent activates a specific corridor
  useEffect(() => {
    if (!activeRouteId) return;
    const route = GLOBAL_DATA_ROUTES.find((r) => r.id === activeRouteId);
    if (!route) return;
    const from = GLOBAL_HUBS.find((h) => h.id === route.fromId);
    const to = GLOBAL_HUBS.find((h) => h.id === route.toId);
    if (!from || !to) return;
    const a = latLonToVec3(from.lat, from.lon, 1);
    const b = latLonToVec3(to.lat, to.lon, 1);
    const mid = a.clone().add(b).normalize();
    const [midLat, midLon] = vec3ToLatLon(mid);
    const chord = a.distanceTo(b);
    const dist = THREE.MathUtils.clamp(2.15 + chord * 0.72, 2.0, 3.45);
    setSelectedCountry(null);
    setShowIndiaDrawer(false);
    cameraApiRef.current?.focusLatLon(midLat, midLon, dist);
  }, [activeRouteId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(360, container.clientHeight);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const isSoftwareGl = detectSoftwareWebGL(renderer);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'block w-full h-full touch-none outline-none';
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D Global Earth showing countries and data routes');
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    const scene = new THREE.Scene();

    // Neutral procedural studio IBL via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.45;
    pmrem.dispose();

    // 3-point warm/cool lighting
    const hemi = new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.75);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(4.5, 3.2, 4.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.35);
    rimLight.position.set(-4.0, 2.0, -3.5);
    scene.add(rimLight);
    const fillLight = new THREE.DirectionalLight(0xa5b4fc, 0.55);
    fillLight.position.set(0.0, -4.0, 2.5);
    scene.add(fillLight);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 40);
    latLonToVec3(WORLD_DEFAULT_CENTER.lat, WORLD_DEFAULT_CENTER.lon, WORLD_DIST, camera.position);
    camera.lookAt(0, 0, 0);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = MIN_DIST;
    controls.maxDistance = MAX_DIST;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.autoRotate = !reducedMotion;
    controls.autoRotateSpeed = 0.42;

    // Composite Earth assembly
    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    const texW = isSoftwareGl ? 1024 : 2048;
    const texH = isSoftwareGl ? 512 : 1024;
    const { colorMap, roughnessMap } = createEarthTextures(parsed.collection, texW, texH);
    const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    colorMap.anisotropy = maxAniso;

    const sphereGeo = new THREE.SphereGeometry(EARTH_RADIUS, isSoftwareGl ? 48 : 72, isSoftwareGl ? 32 : 48);
    const sphereMat = new THREE.MeshStandardMaterial({
      map: colorMap,
      roughnessMap,
      roughness: 0.92,
      metalness: 0.14,
    });
    const earthMesh = new THREE.Mesh(sphereGeo, sphereMat);
    earthGroup.add(earthMesh);

    // 3D country borders
    const allBorders = buildBorderLineSegments(parsed.collection.features, EARTH_RADIUS + 0.0028, 0x64748b, 0.36);
    earthGroup.add(allBorders);

    // India crisp highlight border
    const indiaFeatures = parsed.collection.features.filter(
      (f) => f.properties?.name === 'India' || String(f.id) === '356',
    );
    const indiaBorder = buildBorderLineSegments(indiaFeatures, EARTH_RADIUS + 0.0046, 0xf8fafc, 0.85);
    earthGroup.add(indiaBorder);

    // Atmospheric Fresnel rim glow
    const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.11, isSoftwareGl ? 32 : 48, isSoftwareGl ? 24 : 36);
    const atmoMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(0.68 - dot(vNormal, vViewDir), 0.0, 1.0), 3.1);
          vec3 col = mix(vec3(0.42, 0.58, 0.88), vec3(0.88, 0.92, 1.0), rim);
          gl_FragColor = vec4(col, rim * 0.52);
        }
      `,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    earthGroup.add(atmoMesh);

    // Subtle inclined orbital telemetry ring
    const ringGeo = new THREE.TorusGeometry(1.26, 0.0018, 6, 128);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI * 0.42;
    ringMesh.rotation.y = 0.24;
    scene.add(ringMesh);

    // Sparse background starfield (far shell)
    const starCount = isSoftwareGl ? 120 : 320;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.sin(i * 12.9898) * 43758.5453;
      const v = Math.sin(i * 78.233) * 43758.5453;
      const fu = u - Math.floor(u);
      const fv = v - Math.floor(v);
      const th = fu * Math.PI * 2;
      const ph = Math.acos(2 * fv - 1);
      const sr = 9.5 + (i % 7) * 0.6;
      starPos[i * 3] = sr * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = sr * Math.cos(ph);
      starPos[i * 3 + 2] = sr * Math.sin(ph) * Math.sin(th);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.025, transparent: true, opacity: 0.35, depthWrite: false });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Hub markers (InstancedMesh)
    const hubPositions = GLOBAL_HUBS.map((h) => latLonToVec3(h.lat, h.lon, EARTH_RADIUS + 0.008));
    const hubGeo = new THREE.SphereGeometry(0.015, 12, 12);
    const hubMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const hubInst = new THREE.InstancedMesh(hubGeo, hubMat, GLOBAL_HUBS.length);
    const hubColors = GLOBAL_HUBS.map((h) => new THREE.Color(h.primary ? '#ffffff' : '#38bdf8'));
    GLOBAL_HUBS.forEach((h, i) => {
      _scale.setScalar(h.primary ? 1.45 : 0.95);
      _mat4.compose(hubPositions[i]!, _quat, _scale);
      hubInst.setMatrixAt(i, _mat4);
      hubInst.setColorAt(i, hubColors[i]!);
    });
    hubInst.instanceMatrix.needsUpdate = true;
    if (hubInst.instanceColor) hubInst.instanceColor.needsUpdate = true;
    earthGroup.add(hubInst);

    // Elevated 3D Global Data Route arcs + traveling packet data
    interface RouteRuntime {
      id: string;
      curve: THREE.QuadraticBezierCurve3;
      line: THREE.Line;
      material: THREE.LineBasicMaterial;
      color: THREE.Color;
      speed: number;
      baseOpacity: number;
    }

    const routesRuntime: RouteRuntime[] = [];
    for (let i = 0; i < GLOBAL_DATA_ROUTES.length; i++) {
      const r = GLOBAL_DATA_ROUTES[i]!;
      const fromHub = GLOBAL_HUBS.find((h) => h.id === r.fromId)!;
      const toHub = GLOBAL_HUBS.find((h) => h.id === r.toId)!;
      const start = latLonToVec3(fromHub.lat, fromHub.lon, EARTH_RADIUS + 0.006);
      const end = latLonToVec3(toHub.lat, toHub.lon, EARTH_RADIUS + 0.006);
      const chord = start.distanceTo(end);
      const lift = EARTH_RADIUS + Math.max(0.09, Math.min(0.56, chord * 0.34));
      const mid = start.clone().add(end).normalize().multiplyScalar(lift);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const pts = curve.getPoints(r.featured ? 56 : 40);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const color = new THREE.Color(r.color);
      const baseOpacity = r.featured ? 0.58 : 0.28;
      const lineMat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      });
      const line = new THREE.Line(lineGeo, lineMat);
      earthGroup.add(line);
      routesRuntime.push({
        id: r.id,
        curve,
        line,
        material: lineMat,
        color,
        speed: 0.16 + (i % 4) * 0.035,
        baseOpacity,
      });
    }

    // Moving data packets along both directions of every route (InstancedMesh)
    const totalPackets = routesRuntime.length * PACKETS_PER_ROUTE;
    const packetGeo = new THREE.SphereGeometry(0.011, 8, 8);
    const packetMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const packetInst = new THREE.InstancedMesh(packetGeo, packetMat, totalPackets);
    for (let ri = 0; ri < routesRuntime.length; ri++) {
      const c = routesRuntime[ri]!.color;
      for (let pi = 0; pi < PACKETS_PER_ROUTE; pi++) {
        packetInst.setColorAt(ri * PACKETS_PER_ROUTE + pi, c);
      }
    }
    if (packetInst.instanceColor) packetInst.instanceColor.needsUpdate = true;
    earthGroup.add(packetInst);

    // Precomputed India subdivision 3D vectors (on sphere surface)
    const indiaVecs = INDIA_SUBDIVISIONS.map((s) => latLonToVec3(s.lat, s.lon, EARTH_RADIUS + 0.008));
    const indiaCenterVec = latLonToVec3(INDIA_CENTER.lat, INDIA_CENTER.lon, EARTH_RADIUS);

    // Smooth camera focus transition goal
    let cameraGoal: THREE.Vector3 | null = null;
    controls.addEventListener('start', () => {
      cameraGoal = null;
    });

    cameraApiRef.current = {
      focusLatLon: (lat, lon, dist) => {
        cameraGoal = latLonToVec3(lat, lon, THREE.MathUtils.clamp(dist, MIN_DIST, MAX_DIST), _vGoal.clone());
        controls.autoRotate = false;
      },
      zoomBy: (factor) => {
        cameraGoal = null;
        const nextDist = THREE.MathUtils.clamp(camera.position.length() * factor, MIN_DIST, MAX_DIST);
        camera.position.setLength(nextDist);
      },
      resetWorld: () => {
        cameraGoal = latLonToVec3(WORLD_DEFAULT_CENTER.lat, WORLD_DEFAULT_CENTER.lon, WORLD_DIST, _vGoal.clone());
        if (!reducedMotion) controls.autoRotate = true;
      },
    };

    // Country hit lookup with bounding-box pre-filter
    const findCountryAt = (lat: number, lon: number): CountryRecord | null => {
      for (let i = 0; i < parsed.records.length; i++) {
        const rec = parsed.records[i]!;
        const [[minLon, minLat], [maxLon, maxLat]] = rec.bounds;
        if (lat < minLat - 0.5 || lat > maxLat + 0.5) continue;
        const wraps = minLon > maxLon;
        if (!wraps && (lon < minLon - 0.5 || lon > maxLon + 0.5)) continue;
        if (geoContains(rec.feature, [lon, lat])) return rec;
      }
      return null;
    };

    // Pointer hover (throttled) and click-to-select
    let lastPick = 0;
    let pointerDownPos: { x: number; y: number } | null = null;
    let lastHovered: string | null = null;

    const pickCountryFromEvent = (ev: PointerEvent): { rec: CountryRecord | null; x: number; y: number } => {
      const rect = renderer.domElement.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      _ndc.set((x / rect.width) * 2 - 1, -(y / rect.height) * 2 + 1);
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObject(earthMesh, false);
      if (!hits.length) return { rec: null, x, y };
      const [lat, lon] = vec3ToLatLon(hits[0]!.point);
      return { rec: findCountryAt(lat, lon), x, y };
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastPick < 45) return;
      lastPick = now;
      const { rec, x, y } = pickCountryFromEvent(ev);
      const badge = hoverBadgeRef.current;
      if (rec) {
        renderer.domElement.style.cursor = 'pointer';
        if (lastHovered !== rec.name) {
          lastHovered = rec.name;
          setHoveredCountryName(rec.name);
        }
        if (badge) {
          badge.style.opacity = '1';
          badge.style.transform = `translate3d(${Math.round(x + 12)}px, ${Math.round(y - 28)}px, 0)`;
          badge.textContent = rec.name === 'India' ? 'India · click for 36 states & UTs' : rec.name;
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        if (lastHovered !== null) {
          lastHovered = null;
          setHoveredCountryName(null);
        }
        if (badge) badge.style.opacity = '0';
      }
    };

    const onPointerLeave = () => {
      if (hoverBadgeRef.current) hoverBadgeRef.current.style.opacity = '0';
      if (lastHovered !== null) {
        lastHovered = null;
        setHoveredCountryName(null);
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (!pointerDownPos) return;
      const dx = ev.clientX - pointerDownPos.x;
      const dy = ev.clientY - pointerDownPos.y;
      pointerDownPos = null;
      if (dx * dx + dy * dy > 36) return; // Drag, not click
      const { rec } = pickCountryFromEvent(ev);
      if (!rec) return;
      if (rec.name === 'India') {
        handleFocusIndia();
      } else {
        handleFocusCountry(rec.name);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver
    let viewW = width;
    let viewH = height;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      viewW = Math.max(280, Math.floor(entry.contentRect.width));
      viewH = Math.max(320, Math.floor(entry.contentRect.height));
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      renderer.setSize(viewW, viewH, false);
    });
    ro.observe(container);

    // Visibility & offscreen pause
    let isVisible = true;
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    const onVisChange = () => {
      if (document.hidden) isVisible = false;
      else isVisible = true;
    };
    document.addEventListener('visibilitychange', onVisChange);

    // Software-WebGL-safe frame scheduler
    let disposed = false;
    let rafId = 0;
    let timerId: number | null = null;
    const gl2 = isSoftwareGl && renderer.getContext() instanceof WebGL2RenderingContext
      ? (renderer.getContext() as WebGL2RenderingContext)
      : null;

    const afterDraw = (fn: () => void) => {
      if (disposed) return;
      if (gl2) {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl2.flush();
          const poll = () => {
            if (disposed) {
              gl2.deleteSync(sync);
              return;
            }
            const status = gl2.clientWaitSync(sync, 0, 0);
            if (status === gl2.ALREADY_SIGNALED || status === gl2.CONDITION_SATISFIED || status === gl2.WAIT_FAILED) {
              gl2.deleteSync(sync);
              timerId = window.setTimeout(() => {
                if (!disposed) rafId = requestAnimationFrame(fn);
              }, 80);
            } else {
              timerId = window.setTimeout(poll, 16);
            }
          };
          timerId = window.setTimeout(poll, 16);
          return;
        }
      }
      rafId = requestAnimationFrame(fn);
    };

    let lastTime = performance.now();
    let elapsed = 0;
    const placedBoxes: Array<[number, number, number, number]> = [];

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (isVisible) {
        if (!reducedMotion) elapsed += dt;

        // Smooth camera focus transition
        if (cameraGoal) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoal.x, 4.8, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoal.y, 4.8, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoal.z, 4.8, dt);
          if (camera.position.distanceTo(cameraGoal) < 0.008) {
            camera.position.copy(cameraGoal);
            cameraGoal = null;
          }
        }

        const camDist = camera.position.length();
        // Resume gentle auto-rotation once user zooms back out to world view without a locked country
        if (!reducedMotion && !cameraGoal && !selectedCountryRef.current && !activeRouteRef.current && camDist > 2.2) {
          controls.autoRotate = true;
        } else if (camDist < 1.9) {
          controls.autoRotate = false;
        }

        controls.update();

        // Update route highlights & traveling data packets
        const selRoute = activeRouteRef.current;
        for (let ri = 0; ri < routesRuntime.length; ri++) {
          const rt = routesRuntime[ri]!;
          const targetOp = selRoute ? (rt.id === selRoute ? 0.96 : 0.14) : rt.baseOpacity;
          rt.material.opacity = THREE.MathUtils.damp(rt.material.opacity, targetOp, 6, dt);

          for (let pi = 0; pi < PACKETS_PER_ROUTE; pi++) {
            const phase = (elapsed * rt.speed + pi / PACKETS_PER_ROUTE + ri * 0.17) % 1;
            // Alternate packet direction (bidirectional India <-> corridor)
            const t = pi % 2 === 0 ? phase : 1 - phase;
            rt.curve.getPoint(t, _vA);
            const pulse = selRoute && rt.id === selRoute ? 1.45 : selRoute ? 0.55 : 0.9 + Math.sin(elapsed * 5 + pi) * 0.2;
            _scale.setScalar(pulse);
            _mat4.compose(_vA, _quat, _scale);
            packetInst.setMatrixAt(ri * PACKETS_PER_ROUTE + pi, _mat4);
          }
        }
        packetInst.instanceMatrix.needsUpdate = true;

        // Pulse primary hub subtly
        for (let i = 0; i < GLOBAL_HUBS.length; i++) {
          const h = GLOBAL_HUBS[i]!;
          const s = h.primary ? 1.45 + Math.sin(elapsed * 2.6) * 0.2 : 0.92;
          _scale.setScalar(s);
          _mat4.compose(hubPositions[i]!, _quat, _scale);
          hubInst.setMatrixAt(i, _mat4);
        }
        hubInst.instanceMatrix.needsUpdate = true;

        ringMesh.rotation.z = elapsed * 0.04;

        // Project 2D hub labels (only facing camera, kept minimal)
        _vCamDir.copy(camera.position).normalize();
        const indiaFacing = indiaCenterVec.dot(_vCamDir) > 0.55;
        const showStatesNow = indiaFacing && (selectedCountryRef.current === 'India' || camDist < 1.88);
        if (showStatesNow !== zoomedIndiaRef.current) {
          zoomedIndiaRef.current = showStatesNow;
          setZoomedOnIndia(showStatesNow);
        }

        const selCountry = selectedCountryRef.current;
        for (let i = 0; i < GLOBAL_HUBS.length; i++) {
          const el = hubLabelRefs.current[i];
          if (!el) continue;
          const hub = GLOBAL_HUBS[i]!;
          const pos = hubPositions[i]!;
          const facing = _vB.copy(pos).normalize().dot(_vCamDir) > 0.25;
          const isRouteEndpoint = selRoute ? selRoute.includes(hub.id) : false;
          const isSelected = selCountry === hub.atlasName;
          const shouldShow =
            facing &&
            !showStatesNow &&
            (hub.primary || isRouteEndpoint || isSelected || (camDist < 2.4 && GLOBAL_DATA_ROUTES.some((r) => r.featured && r.toId === hub.id)));

          if (!shouldShow) {
            el.style.opacity = '0';
            continue;
          }
          _vProj.copy(pos).project(camera);
          const sx = (_vProj.x * 0.5 + 0.5) * viewW;
          const sy = (-_vProj.y * 0.5 + 0.5) * viewH;
          if (sx < 24 || sx > viewW - 24 || sy < 24 || sy > viewH - 72) {
            el.style.opacity = '0';
            continue;
          }
          el.style.opacity = isRouteEndpoint || isSelected || hub.primary ? '0.96' : '0.72';
          el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy - 14)}px, 0) translate(-50%, -100%)`;
        }

        // Project India 28 states + 8 UTs with greedy 2D non-overlap culling
        placedBoxes.length = 0;
        for (let i = 0; i < INDIA_SUBDIVISIONS.length; i++) {
          const el = stateLabelRefs.current[i];
          if (!el) continue;
          if (!showStatesNow) {
            el.style.opacity = '0';
            continue;
          }
          const pos = indiaVecs[i]!;
          if (_vB.copy(pos).normalize().dot(_vCamDir) <= 0.35) {
            el.style.opacity = '0';
            continue;
          }
          _vProj.copy(pos).project(camera);
          const sx = (_vProj.x * 0.5 + 0.5) * viewW;
          const sy = (-_vProj.y * 0.5 + 0.5) * viewH;
          if (sx < 18 || sx > viewW - 18 || sy < 18 || sy > viewH - 68) {
            el.style.opacity = '0';
            continue;
          }
          const sub = INDIA_SUBDIVISIONS[i]!;
          const compact = camDist > 1.56;
          const labelW = compact ? 26 : Math.min(118, sub.name.length * 5.6 + 10);
          const labelH = 15;
          const x0 = sx - labelW / 2;
          const y0 = sy - labelH / 2;
          let collides = false;
          for (let b = 0; b < placedBoxes.length; b++) {
            const box = placedBoxes[b]!;
            if (x0 < box[2] && x0 + labelW > box[0] && y0 < box[3] && y0 + labelH > box[1]) {
              collides = true;
              break;
            }
          }
          if (collides) {
            el.style.opacity = '0';
            continue;
          }
          placedBoxes.push([x0, y0, x0 + labelW, y0 + labelH]);
          const text = compact ? sub.code : sub.name;
          if (el.textContent !== text) el.textContent = text;
          el.style.opacity = '0.94';
          el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -50%)`;
        }

        renderer.render(scene, camera);
      }

      afterDraw(tick);
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (timerId !== null) clearTimeout(timerId);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisChange);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      envTarget.dispose();
      colorMap.dispose();
      roughnessMap.dispose();
      sphereGeo.dispose();
      sphereMat.dispose();
      allBorders.geometry.dispose();
      (allBorders.material as THREE.Material).dispose();
      indiaBorder.geometry.dispose();
      (indiaBorder.material as THREE.Material).dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      hubGeo.dispose();
      hubMat.dispose();
      hubInst.dispose();
      packetGeo.dispose();
      packetMat.dispose();
      packetInst.dispose();
      for (const rt of routesRuntime) {
        rt.line.geometry.dispose();
        rt.material.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [parsed]);

  const activeSelectionText = selectedSubdivision
    ? `India · ${selectedSubdivision.name} (${selectedSubdivision.type === 'ut' ? 'UT' : 'State'})`
    : selectedCountry
    ? selectedCountry === 'India'
      ? 'India · 28 States & 8 UTs'
      : selectedCountry
    : hoveredCountryName;

  return (
    <div className="space-y-4">
      <div data-theme-keep="dark" className="relative w-full h-[460px] sm:h-[540px] lg:h-[600px] rounded-xl bg-[#05060A] border border-[#20202A] shadow-[0_24px_80px_-32px_rgba(56,189,248,0.22)] overflow-hidden select-none">
        {/* Radial ambient vignette behind Earth */}
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(56,189,248,0.11),rgba(99,102,241,0.06)_28%,rgba(5,6,10,0.24)_52%,#05060A_80%)]"
          aria-hidden="true"
        />

        {webglUnavailable ? (
          <div className="relative z-10 h-full flex flex-col items-center justify-center text-center px-6 space-y-3">
            <Globe className="w-10 h-10 text-[#52525B]" />
            <p className="text-sm font-medium text-white">3D WebGL view unavailable in this browser session</p>
            <p className="text-xs text-[#8B8B94] max-w-md">
              All {parsed.records.length} country boundaries, 36 Indian states &amp; union territories, and global data corridors remain accessible in the controls below.
            </p>
          </div>
        ) : (
          <div ref={containerRef} className="relative z-0 w-full h-full" />
        )}

        {/* Projected 2D hub labels (ref-mutated, zero React re-renders per frame) */}
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
          {GLOBAL_HUBS.map((hub, idx) => (
            <div
              key={hub.id}
              ref={(el) => {
                hubLabelRefs.current[idx] = el;
              }}
              className="absolute top-0 left-0 opacity-0 transition-opacity duration-150 px-1.5 py-0.5 rounded bg-[#09090B]/90 border border-[#2A2A32] text-[10px] font-mono text-[#E4E4E7] whitespace-nowrap"
            >
              {hub.country}
            </div>
          ))}

          {/* Projected 2D India States & UTs labels (visible on zoom/selection) */}
          {INDIA_SUBDIVISIONS.map((sub, idx) => (
            <div
              key={sub.code}
              ref={(el) => {
                stateLabelRefs.current[idx] = el;
              }}
              className={`absolute top-0 left-0 opacity-0 transition-opacity duration-150 px-1 py-0.5 rounded text-[9.5px] font-medium whitespace-nowrap ${
                selectedSubdivision?.code === sub.code
                  ? 'bg-white text-[#050505]'
                  : sub.type === 'ut'
                  ? 'bg-[#09090B]/92 text-sky-300 border border-sky-500/35'
                  : 'bg-[#09090B]/88 text-[#F4F4F5] border border-[#2D3342]'
              }`}
            >
              {sub.code}
            </div>
          ))}

          {/* Floating hovered country readout */}
          <div
            ref={hoverBadgeRef}
            className="absolute top-0 left-0 opacity-0 transition-opacity duration-100 px-2.5 py-1 rounded-md bg-[#09090B]/95 border border-[#34343F] text-[11px] font-medium text-white whitespace-nowrap shadow-lg"
          />
        </div>

        {/* Quiet top-left selection readout (only when active) */}
        {activeSelectionText && (
          <div className="pointer-events-none absolute top-4 left-4 z-20 px-3 py-1.5 rounded-md bg-[#09090B]/92 border border-[#27272E] text-xs font-medium text-white">
            {activeSelectionText}
          </div>
        )}

        {/* Single compact bottom-center control dock (solid bg, no backdrop-blur over WebGL, no stop/pause button) */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] flex items-center gap-1.5 p-1.5 rounded-lg bg-[#09090B]/94 border border-[#26262E]">
          <div className="relative">
            <div className="flex items-center">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-2.5 pointer-events-none" />
              <input
                type="search"
                value={countrySearch}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => {
                  setCountrySearch(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={`Search ${parsed.records.length} countries...`}
                aria-label="Search country on globe"
                className="w-36 sm:w-48 pl-8 pr-2.5 py-1.5 text-xs bg-[#111115] border border-[#23232A] focus:border-[#52525B] rounded-md text-white placeholder:text-[#71717A] outline-none"
              />
            </div>
            {searchOpen && searchMatches.length > 0 && (
              <ul
                role="listbox"
                aria-label="Matching countries"
                className="absolute bottom-full mb-2 left-0 w-56 max-h-56 overflow-y-auto rounded-md bg-[#0B0B0E] border border-[#2A2A32] py-1 shadow-xl z-30"
              >
                {searchMatches.map((rec) => (
                  <li key={rec.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleFocusCountry(rec.name);
                      }}
                      className="w-full text-left px-3 py-1.5 text-xs text-[#D4D4D8] hover:bg-[#191920] hover:text-white cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{rec.name}</span>
                      {rec.name === 'India' && <span className="text-[10px] text-sky-300 shrink-0">36</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={handleFocusIndia}
            className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCountry === 'India' || zoomedOnIndia
                ? 'bg-white text-[#050505]'
                : 'text-[#D4D4D8] hover:text-white hover:bg-[#18181D]'
            }`}
          >
            India <span className="hidden sm:inline">(36)</span>
          </button>

          <button
            type="button"
            onClick={handleResetWorld}
            title="Reset to world view"
            aria-label="Reset to world view"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#D4D4D8] hover:text-white hover:bg-[#18181D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">World</span>
          </button>

          <div className="h-4 w-px bg-[#24242C] hidden sm:block" aria-hidden="true" />

          <button
            type="button"
            onClick={() => cameraApiRef.current?.zoomBy(0.8)}
            aria-label="Zoom in"
            className="hidden sm:inline-flex items-center justify-center w-7 h-7 text-[#D4D4D8] hover:text-white hover:bg-[#18181D] rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => cameraApiRef.current?.zoomBy(1.25)}
            aria-label="Zoom out"
            className="hidden sm:inline-flex items-center justify-center w-7 h-7 text-[#D4D4D8] hover:text-white hover:bg-[#18181D] rounded-md cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expandable India 28 States & 8 Union Territories complete index (visible when India selected or zoomed in) */}
      {(showIndiaDrawer || zoomedOnIndia) && (
        <div className="rgb-card rounded-xl bg-[#09090B] border border-[#1F1F26] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-white">
                India Coverage — 28 States &amp; 8 Union Territories (36)
              </h3>
              <p className="text-xs text-[#8B8B94]">
                Select any state or union territory to center the globe on it.
                {selectedSubdivision ? ` Focused: ${selectedSubdivision.name} (Capital: ${selectedSubdivision.capital}).` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex p-0.5 rounded-md bg-[#111115] border border-[#23232A] text-xs">
                {(
                  [
                    { id: 'all', label: 'All (36)' },
                    { id: 'state', label: 'States (28)' },
                    { id: 'ut', label: 'UTs (8)' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setIndiaFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-sm cursor-pointer transition-colors ${
                      indiaFilter === tab.id ? 'bg-white text-[#050505] font-medium' : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleResetWorld}
                aria-label="Close India states panel"
                className="w-7 h-7 inline-flex items-center justify-center text-[#8B8B94] hover:text-white rounded-md hover:bg-[#16161B] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
            {filteredSubdivisions.map((sub) => {
              const active = selectedSubdivision?.code === sub.code;
              return (
                <button
                  key={sub.code}
                  type="button"
                  onClick={() => handleFocusSubdivision(sub)}
                  className={`text-left px-2.5 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#050505] border-white'
                      : 'bg-[#0E0E12] text-[#D4D4D8] border-[#1F1F26] hover:border-[#3F3F48] hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[10px] opacity-70">{sub.code}</span>
                    {sub.type === 'ut' && (
                      <span className={`text-[9.5px] font-medium ${active ? 'text-[#050505]' : 'text-sky-400'}`}>UT</span>
                    )}
                  </div>
                  <div className="truncate font-medium mt-0.5" title={sub.name}>
                    {sub.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
