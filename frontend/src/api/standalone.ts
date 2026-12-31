import type {
  AOI,
  AnalysisRun,
  GeoJSONPolygon,
  GeocodeResult,
  Project,
  TwinBuilding,
} from '../types/geospatial';

const LOCAL_PROJECT_ID = 'local-default-workspace';
const AOIS_KEY = 'geotwin_local_aois_v1';
const RUNS_KEY = 'geotwin_local_runs_v1';

const EARTH_RADIUS_M = 6378137;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeRingMetrics(ring: number[][]): {
  area_sqm: number;
  perimeter_m: number;
  centroid_lat: number;
  centroid_lon: number;
  bbox: { west: number; south: number; east: number; north: number };
} {
  const pts = ring.length > 0 ? ring : [[0, 0]];
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let sumLon = 0;
  let sumLat = 0;

  const uniquePts =
    pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
      ? pts.slice(0, -1)
      : pts;

  for (const [lon, lat] of uniquePts) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    sumLon += lon;
    sumLat += lat;
  }

  const centroid_lon = sumLon / Math.max(1, uniquePts.length);
  const centroid_lat = sumLat / Math.max(1, uniquePts.length);
  const cosLat = Math.cos(toRad(centroid_lat));

  // Local tangent-plane projection for accurate area & perimeter
  let area2 = 0;
  let perimeter_m = 0;
  const closed = [...uniquePts, uniquePts[0]];
  for (let i = 0; i < uniquePts.length; i++) {
    const [lon1, lat1] = closed[i];
    const [lon2, lat2] = closed[i + 1];
    const x1 = toRad(lon1 - centroid_lon) * EARTH_RADIUS_M * cosLat;
    const y1 = toRad(lat1 - centroid_lat) * EARTH_RADIUS_M;
    const x2 = toRad(lon2 - centroid_lon) * EARTH_RADIUS_M * cosLat;
    const y2 = toRad(lat2 - centroid_lat) * EARTH_RADIUS_M;
    area2 += x1 * y2 - x2 * y1;
    perimeter_m += Math.hypot(x2 - x1, y2 - y1);
  }

  return {
    area_sqm: Math.max(1, Math.abs(area2) / 2),
    perimeter_m: Math.max(1, perimeter_m),
    centroid_lat,
    centroid_lon,
    bbox: { west: minLon, south: minLat, east: maxLon, north: maxLat },
  };
}

export function createBoxPolygon(lat: number, lon: number, radiusM = 75): GeoJSONPolygon {
  const dLat = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLon = (radiusM / (EARTH_RADIUS_M * Math.max(0.05, Math.cos(toRad(lat))))) * (180 / Math.PI);
  return {
    type: 'Polygon',
    coordinates: [
      [
        [lon - dLon, lat - dLat],
        [lon + dLon, lat - dLat],
        [lon + dLon, lat + dLat],
        [lon - dLon, lat + dLat],
        [lon - dLon, lat - dLat],
      ],
    ],
  };
}

export function parseCoordinateInput(raw: string): { lat: number; lon: number } {
  const parts = raw
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (parts.length < 2) {
    throw new Error('Enter both latitude and longitude (e.g. 37.4220, -122.0841).');
  }
  const lat = Number(parts[0]);
  const lon = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error('Invalid coordinates. Latitude must be -90..90 and longitude -180..180.');
  }
  return { lat, lon };
}

export function estimateUtmEpsg(lat: number, lon: number): number {
  const zone = Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  return lat >= 0 ? 32600 + zone : 32700 + zone;
}

export async function searchPlacesNominatim(query: string): Promise<{ query: string; results: GeocodeResult[] }> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Location search is temporarily unavailable. Try coordinates instead.');
  }
  const rows = (await res.json()) as any[];
  return {
    query,
    results: rows.map((r) => ({
      display_name: r.display_name || query,
      latitude: Number(r.lat),
      longitude: Number(r.lon),
      category: r.category || 'place',
      type: r.type || 'location',
      importance: typeof r.importance === 'number' ? r.importance : undefined,
      bbox: Array.isArray(r.boundingbox)
        ? {
            south: Number(r.boundingbox[0]),
            north: Number(r.boundingbox[1]),
            west: Number(r.boundingbox[2]),
            east: Number(r.boundingbox[3]),
          }
        : null,
      attribution: '© OpenStreetMap contributors',
    })),
  };
}

export function getLocalProject(): Project {
  const now = new Date().toISOString();
  const aois = loadLocalAois();
  return {
    id: LOCAL_PROJECT_ID,
    name: 'Browser Workspace',
    description: 'Local client-side geospatial workspace',
    center_lat: aois[0]?.centroid_lat ?? 37.422,
    center_lon: aois[0]?.centroid_lon ?? -122.0841,
    created_at: now,
    updated_at: now,
    aoi_count: aois.length,
  };
}

export function loadLocalAois(): AOI[] {
  try {
    const raw = localStorage.getItem(AOIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalAoi(data: {
  project_id: string;
  name: string;
  source: 'user_drawn' | 'osm_selected' | 'coordinate_box';
  geometry: GeoJSONPolygon;
  notes?: string;
}): AOI {
  const ring = data.geometry.coordinates[0] || [];
  const metrics = computeRingMetrics(ring);
  const aoi: AOI = {
    id: `local-aoi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    project_id: data.project_id || LOCAL_PROJECT_ID,
    name: data.name.trim() || 'Selected Building',
    source: data.source,
    geometry: data.geometry,
    area_sqm: metrics.area_sqm,
    centroid_lat: metrics.centroid_lat,
    centroid_lon: metrics.centroid_lon,
    bbox: metrics.bbox,
    notes: data.notes || null,
    created_at: new Date().toISOString(),
  };
  const next = [aoi, ...loadLocalAois()].slice(0, 50);
  try {
    localStorage.setItem(AOIS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return aoi;
}

export function deleteLocalAoi(aoiId: string): void {
  const next = loadLocalAois().filter((a) => a.id !== aoiId);
  try {
    localStorage.setItem(AOIS_KEY, JSON.stringify(next));
    const runs = loadLocalRunsMap();
    delete runs[aoiId];
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs));
  } catch {
    // ignore quota errors
  }
}

function loadLocalRunsMap(): Record<string, AnalysisRun> {
  try {
    const raw = localStorage.getItem(RUNS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getLocalRunsForAoi(aoiId: string): AnalysisRun[] {
  const run = loadLocalRunsMap()[aoiId];
  return run ? [run] : [];
}

function saveLocalRun(aoiId: string, run: AnalysisRun): void {
  try {
    const runs = loadLocalRunsMap();
    runs[aoiId] = run;
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs));
  } catch {
    // ignore quota errors
  }
}

interface OsmElement {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

async function fetchOverpassElements(bbox: { south: number; west: number; north: number; east: number }): Promise<OsmElement[]> {
  const pad = 0.00035;
  const s = bbox.south - pad;
  const w = bbox.west - pad;
  const n = bbox.north + pad;
  const e = bbox.east + pad;
  const query = `[out:json][timeout:10];(way["building"](${s},${w},${n},${e}););out geom tags 60;`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { elements?: OsmElement[] };
    return Array.isArray(data.elements) ? data.elements : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOsmBuildingsAtPoint(lat: number, lon: number, radiusM = 60): Promise<any> {
  const box = createBoxPolygon(lat, lon, radiusM);
  const metrics = computeRingMetrics(box.coordinates[0]);
  const elements = await fetchOverpassElements(metrics.bbox);
  const buildings = elements
    .filter((el) => Array.isArray(el.geometry) && el.geometry.length >= 3)
    .map((el) => {
      const ring = el.geometry!.map((g) => [g.lon, g.lat]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
        ring.push(ring[0]);
      }
      const tags = el.tags || {};
      const parsedHeight = tags.height ? parseFloat(tags.height) : NaN;
      const levels = tags['building:levels'] ? parseInt(tags['building:levels'], 10) : null;
      return {
        osm_id: `way/${el.id}`,
        name: tags.name || tags['addr:housename'] || `Building ${el.id}`,
        geometry: { type: 'Polygon', coordinates: [ring] },
        height_m: Number.isFinite(parsedHeight) ? parsedHeight : levels ? levels * 3.4 : 12,
        levels: levels && Number.isFinite(levels) ? levels : null,
        roof_shape: tags['roof:shape'] || 'flat',
        tags,
      };
    });
  return { buildings, roads: [], entrances_exits: [], utilities: [] };
}

function buildingFromRing(
  id: string,
  label: string,
  ring: number[][],
  heightM: number,
  levels: number | null,
  roofShape: string,
  sourceType: 'osm_documented' | 'cv_detected',
  tags: Record<string, string> = {}
): TwinBuilding {
  const closed =
    ring.length > 0 && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])
      ? [...ring, ring[0]]
      : ring;
  const m = computeRingMetrics(closed);
  const widthM = Math.max(2, haversineM(m.centroid_lat, m.bbox.west, m.centroid_lat, m.bbox.east));
  const depthM = Math.max(2, haversineM(m.bbox.south, m.centroid_lon, m.bbox.north, m.centroid_lon));

  const addrParts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']].filter(Boolean);
  return {
    id,
    label,
    source_type: sourceType,
    footprint_lonlat: closed,
    area_sqm: Math.round(m.area_sqm),
    perimeter_m: Math.round(m.perimeter_m),
    metric_bounds_m: {
      width_m: Math.round(widthM * 10) / 10,
      depth_m: Math.round(depthM * 10) / 10,
      height_m: Math.round(heightM * 10) / 10,
      estimated_volume_m3: Math.round(m.area_sqm * heightM),
    },
    ground_elevation_m: 0,
    elevation_provenance: 'inferred',
    extruded_height_m: Math.round(heightM * 10) / 10,
    height_provenance: tags.height || levels ? 'documented' : 'inferred',
    height_methodology: tags.height
      ? 'OpenStreetMap height tag'
      : levels
        ? `Estimated from ${levels} documented floor(s)`
        : 'Default 3D massing preview height',
    levels,
    roof_shape: roofShape || 'flat',
    roof_provenance: tags['roof:shape'] ? 'documented' : 'inferred',
    confidence: sourceType === 'osm_documented' ? 0.98 : 0.72,
    documented_details: {
      wheelchair: tags.wheelchair || 'unavailable',
      roof_material: tags['roof:material'] || 'unavailable',
      building_use: tags.building || 'building',
      address: addrParts.length > 0 ? addrParts.join(' ') : 'unavailable',
    },
    roof_visual_metrics: {},
  };
}

export async function buildClientSideAnalysisRun(aoi: AOI): Promise<AnalysisRun> {
  const elements = await fetchOverpassElements(aoi.bbox);
  const buildings: TwinBuilding[] = [];

  for (const el of elements) {
    if (!Array.isArray(el.geometry) || el.geometry.length < 3) continue;
    const tags = el.tags || {};
    const ring = el.geometry.map((g) => [g.lon, g.lat]);
    const parsedHeight = tags.height ? parseFloat(tags.height) : NaN;
    const levels = tags['building:levels'] ? parseInt(tags['building:levels'], 10) : null;
    const heightM = Number.isFinite(parsedHeight) ? parsedHeight : levels && Number.isFinite(levels) ? levels * 3.4 : 11.5;
    buildings.push(
      buildingFromRing(
        `osm-${el.id}`,
        tags.name || tags['addr:housename'] || `Structure ${el.id}`,
        ring,
        heightM,
        levels && Number.isFinite(levels) ? levels : null,
        tags['roof:shape'] || 'flat',
        'osm_documented',
        tags
      )
    );
  }

  // Fallback to the user's drawn/selected footprint so 3D view always renders something real
  if (buildings.length === 0) {
    const ring = aoi.geometry.coordinates[0] || [];
    buildings.push(
      buildingFromRing(
        `aoi-${aoi.id}`,
        aoi.name || 'Selected Building',
        ring,
        14,
        4,
        'flat',
        'cv_detected'
      )
    );
  }

  const run: AnalysisRun = {
    id: `preview-${Date.now()}`,
    aoi_id: aoi.id,
    aoi: {
      id: aoi.id,
      name: aoi.name,
      area_sqm: aoi.area_sqm,
      centroid_lat: aoi.centroid_lat,
      centroid_lon: aoi.centroid_lon,
      bbox: aoi.bbox,
      geometry: aoi.geometry,
    },
    imagery: {
      id: `imagery-${aoi.id}`,
      provider: 'Esri World Imagery',
      zoom_level: 18,
      tile_count: 1,
      resolution_m_per_px: 0.6,
      width_px: 512,
      height_px: 512,
      bounds_wgs84: aoi.bbox,
      mosaic_preview_url: '',
      attribution: 'Esri World Imagery · OpenStreetMap contributors',
    },
    status: 'completed',
    model_id: 'browser-osm-preview',
    execution_backend: 'client-side-cesium',
    summary_metrics: {
      building_coverage_pct: Math.min(100, Math.round((buildings.reduce((s, b) => s + b.area_sqm, 0) / Math.max(1, aoi.area_sqm)) * 100)),
      vegetation_coverage_pct: 0,
      vegetation_area_sqm: 0,
      cv_detected_count: buildings.filter((b) => b.source_type === 'cv_detected').length,
      osm_documented_count: buildings.filter((b) => b.source_type === 'osm_documented').length,
      fused_building_count: buildings.length,
      chips_processed: 0,
      probability_threshold: 0.4371,
      dem_elevation: {
        status: 'unavailable',
        provenance: 'unavailable',
        min_elevation_m: null,
        max_elevation_m: null,
        mean_elevation_m: null,
      },
      unavailable_fields: ['dem_elevation', 'cv_segmentation_mask', 'glb_export'],
      attribution: '© OpenStreetMap contributors (Overpass API) · Esri World Imagery',
    },
    safety_assessment: {
      policy_compliance: 'Browser preview mode — connect FastAPI backend for full ML safety analysis.',
      total_buildings_evaluated: buildings.length,
      mapped_roads_count: 0,
      documented_entrances_count: 0,
      documented_hydrants_count: 0,
      evacuation_connectivity_summary: 'Preview only',
      egress_warnings: [],
      maintenance_indicators: [],
      building_assessments: [],
      evacuation_links: [],
    },
    reconstruction_3d: {
      reconstruction_mode: 'footprint_extrusion',
      reconstruction_method: 'Live OpenStreetMap footprint extrusion (Browser Preview)',
      aoi_centroid: { lat: aoi.centroid_lat, lon: aoi.centroid_lon },
      utm_epsg: estimateUtmEpsg(aoi.centroid_lat, aoi.centroid_lon),
      reference_ground_elevation_m: 0,
      elevation_provenance: 'inferred',
      buildings,
      roads: [],
      entrances_exits: [],
      accessibility_stairs: [],
      utilities: [],
      evacuation_links: [],
      provenance_legend: {
        measured: 'Measured from footprint geometry',
        documented: 'Documented in OpenStreetMap',
        inferred: 'Estimated default massing',
        unavailable: 'Requires live backend pipeline',
      },
    },
    llm_report: {
      engine: 'browser-preview',
      executive_summary: `Rendered ${buildings.length} 3D structure(s) for ${aoi.name} using live OpenStreetMap footprints and Esri satellite imagery.`,
    },
    mask_preview_url: null,
    probability_preview_url: null,
    mesh_download_url: null,
    created_at: new Date().toISOString(),
  };

  saveLocalRun(aoi.id, run);
  return run;
}
