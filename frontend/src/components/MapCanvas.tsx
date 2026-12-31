import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawSelectMode,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';

import { LocateFixed } from 'lucide-react';
import { api, resolveAssetUrl } from '../api/client';
import type { AOI, AnalysisRun, GeoJSONPolygon, GpsFix, MapLayerState } from '../types/geospatial';
import type { DrawMode } from './CoordinateSearchPanel';

function createCirclePolygon(lon: number, lat: number, radiusM: number, steps = 48): GeoJSON.Polygon {
  const r = Math.max(4, Math.min(radiusM, 5000));
  const latRad = (lat * Math.PI) / 180;
  const dLat = (r / 6378137) * (180 / Math.PI);
  const dLon = (r / (6378137 * Math.max(0.05, Math.cos(latRad)))) * (180 / Math.PI);
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export interface MapCanvasHandle {
  flyTo: (lat: number, lon: number, zoom?: number) => void;
  setPitch: (pitch: number) => void;
  resetNorth: () => void;
  clearDrawings: () => void;
}

interface MapCanvasProps {
  layers: MapLayerState;
  drawMode: DrawMode;
  aois: AOI[];
  selectedAoiId: string | null;
  draftPolygon: GeoJSONPolygon | null;
  activeRun: AnalysisRun | null;
  onDraftPolygonChange: (poly: GeoJSONPolygon | null) => void;
  onStartBuildingEdit: (building: { id: string; label: string } | null, poly: GeoJSONPolygon | null) => void;
  onOsmBuildingPicked: (name: string, poly: GeoJSONPolygon) => void;
  onSelectAoi: (aoi: AOI) => void;
  gpsLocation?: GpsFix | null;
  gpsActive?: boolean;
  onRecenterGps?: () => void;
}

const SATELLITE_URL =
  (import.meta.env.VITE_MAP_SATELLITE_URL as string | undefined) ||
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(
  (
    {
      layers,
      drawMode,
      aois,
      selectedAoiId,
      draftPolygon,
      activeRun,
      onDraftPolygonChange,
      onStartBuildingEdit,
      onOsmBuildingPicked,
      onSelectAoi,
      gpsLocation = null,
      gpsActive = false,
      onRecenterGps,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const drawRef = useRef<TerraDraw | null>(null);
    const drawModeRef = useRef<DrawMode>(drawMode);
    drawModeRef.current = drawMode;
    const aoisRef = useRef<AOI[]>(aois);
    aoisRef.current = aois;
    const activeRunRef = useRef<AnalysisRun | null>(activeRun);
    activeRunRef.current = activeRun;

    const [mapReady, setMapReady] = useState(false);
    const [hudCoords, setHudCoords] = useState({ lat: 37.422, lon: -122.0841, zoom: 16.5, pitch: 40 });
    const [pickMessage, setPickMessage] = useState<string | null>(null);

    useImperativeHandle(ref, () => ({
      flyTo: (lat, lon, zoom = 18) => {
        mapRef.current?.flyTo({ center: [lon, lat], zoom, essential: true, duration: 1300 });
      },
      setPitch: (pitch) => {
        mapRef.current?.easeTo({ pitch, duration: 500 });
      },
      resetNorth: () => {
        mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 500 });
      },
      clearDrawings: () => {
        drawRef.current?.clear();
      },
    }));

    useEffect(() => {
      if (!containerRef.current) return;

      const map = new maplibregl.Map({
        container: containerRef.current,
        center: [-122.0841, 37.422],
        zoom: 16.5,
        pitch: 40,
        bearing: 0,
        maxPitch: 75,
        canvasContextAttributes: { antialias: true },
        style: {
          version: 8,
          sources: {
            satellite: {
              type: 'raster',
              tiles: [SATELLITE_URL],
              tileSize: 256,
              maxzoom: 19,
              attribution: 'Esri World Imagery',
            },
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              maxzoom: 19,
              attribution: '© OpenStreetMap contributors',
            },
            hybrid_labels: {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              maxzoom: 19,
            },
            hybrid_roads: {
              type: 'raster',
              tiles: [
                'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
              ],
              tileSize: 256,
              maxzoom: 19,
            },
            'terrarium-dem': {
              type: 'raster-dem',
              tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
              tileSize: 256,
              encoding: 'terrarium',
              maxzoom: 15,
            },
          },
          layers: [
            { id: 'basemap-satellite', type: 'raster', source: 'satellite' },
            { id: 'basemap-osm', type: 'raster', source: 'osm', layout: { visibility: 'none' } },
            {
              id: 'basemap-hybrid-roads',
              type: 'raster',
              source: 'hybrid_roads',
              layout: { visibility: 'none' },
            },
            {
              id: 'basemap-hybrid-labels',
              type: 'raster',
              source: 'hybrid_labels',
              layout: { visibility: 'none' },
            },
          ],
        },
      });

      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
      map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

      map.on('mousemove', (e) => {
        setHudCoords({
          lat: e.lngLat.lat,
          lon: e.lngLat.lng,
          zoom: map.getZoom(),
          pitch: map.getPitch(),
        });
      });

      map.on('load', () => {
        const emptyFC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
        map.addSource('saved-aois', { type: 'geojson', data: emptyFC });
        map.addSource('cv-buildings', { type: 'geojson', data: emptyFC });
        map.addSource('osm-roads', { type: 'geojson', data: emptyFC });
        map.addSource('osm-points', { type: 'geojson', data: emptyFC });
        map.addSource('evac-links', { type: 'geojson', data: emptyFC });

        map.addLayer({
          id: 'saved-aois-fill',
          type: 'fill',
          source: 'saved-aois',
          paint: {
            'fill-color': ['case', ['==', ['get', 'selected'], true], '#e85d2a', '#a19f96'],
            'fill-opacity': ['case', ['==', ['get', 'selected'], true], 0.14, 0.06],
          },
        });
        map.addLayer({
          id: 'saved-aois-outline',
          type: 'line',
          source: 'saved-aois',
          paint: {
            'line-color': ['case', ['==', ['get', 'selected'], true], '#e85d2a', '#d6d4cc'],
            'line-width': ['case', ['==', ['get', 'selected'], true], 2.5, 1.5],
          },
        });

        map.addLayer({
          id: 'osm-roads-line',
          type: 'line',
          source: 'osm-roads',
          paint: {
            'line-color': '#cbd5e1',
            'line-width': 2.2,
            'line-opacity': 0.8,
          },
        });

        map.addLayer({
          id: 'evac-links-line',
          type: 'line',
          source: 'evac-links',
          paint: {
            'line-color': '#34d399',
            'line-width': 2.5,
            'line-dasharray': [2, 2],
          },
        });

        map.addLayer({
          id: 'cv-buildings-2d',
          type: 'fill',
          source: 'cv-buildings',
          paint: {
            'fill-color': [
              'match',
              ['get', 'source_type'],
              'fused',
              '#38bdf8',
              'osm_documented',
              '#34d399',
              '#fbbf24',
            ],
            'fill-opacity': 0.4,
            'fill-outline-color': '#ffffff',
          },
        });

        map.addLayer({
          id: 'cv-buildings-3d',
          type: 'fill-extrusion',
          source: 'cv-buildings',
          paint: {
            'fill-extrusion-color': [
              'match',
              ['get', 'source_type'],
              'fused',
              '#38bdf8',
              'osm_documented',
              '#34d399',
              '#fbbf24',
            ],
            'fill-extrusion-height': ['coalesce', ['get', 'height_m'], 8],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.78,
          },
        });

        map.addLayer({
          id: 'osm-points-circle',
          type: 'circle',
          source: 'osm-points',
          paint: {
            'circle-radius': 6,
            'circle-color': [
              'match',
              ['get', 'category'],
              'entrance',
              '#34d399',
              'exit',
              '#f87171',
              'utility',
              '#fbbf24',
              '#a78bfa',
            ],
            'circle-stroke-width': 1.5,
            'circle-stroke-color': '#090e17',
          },
        });

        map.on('click', 'saved-aois-fill', (ev) => {
          if (drawModeRef.current !== 'static') return;
          const aoiId = ev.features?.[0]?.properties?.id;
          const found = aoisRef.current.find((a) => a.id === aoiId);
          if (found) onSelectAoi(found);
        });

        // Click a detected building in edit_building mode to load into TerraDraw vertex editor
        const onBuildingClick = (ev: maplibregl.MapLayerMouseEvent) => {
          if (drawModeRef.current !== 'edit_building') return;
          const bId = ev.features?.[0]?.properties?.id;
          const bLabel = ev.features?.[0]?.properties?.label || 'Building';
          const twinB = activeRunRef.current?.reconstruction_3d?.buildings?.find((b) => b.id === bId);
          if (!twinB || !drawRef.current) return;
          const poly: GeoJSONPolygon = { type: 'Polygon', coordinates: [twinB.footprint_lonlat] };
          drawRef.current.clear();
          drawRef.current.addFeatures([
            {
              type: 'Feature',
              geometry: poly,
              properties: { mode: 'polygon' },
            },
          ]);
          drawRef.current.setMode('select');
          onStartBuildingEdit({ id: twinB.id, label: bLabel }, poly);
          setPickMessage(`Editing vertices for ${bLabel}. Drag points then click Save Building Edit.`);
          setTimeout(() => setPickMessage(null), 3500);
        };
        map.on('click', 'cv-buildings-2d', onBuildingClick);
        map.on('click', 'cv-buildings-3d', onBuildingClick);

        const draw = new TerraDraw({
          adapter: new TerraDrawMapLibreGLAdapter({ map }),
          modes: [
            new TerraDrawPolygonMode(),
            new TerraDrawRectangleMode(),
            new TerraDrawSelectMode({
              flags: {
                polygon: {
                  feature: {
                    draggable: true,
                    coordinates: { midpoints: true, draggable: true, deletable: true },
                  },
                },
                rectangle: {
                  feature: {
                    draggable: true,
                    coordinates: { midpoints: false, draggable: true, deletable: false },
                  },
                },
              },
            }),
          ],
        });
        draw.start();

        draw.on('finish', () => {
          const snapshot = draw.getSnapshot();
          const lastPoly = [...snapshot].reverse().find((f) => f.geometry.type === 'Polygon');
          if (lastPoly && lastPoly.geometry.type === 'Polygon') {
            onDraftPolygonChange({
              type: 'Polygon',
              coordinates: lastPoly.geometry.coordinates as number[][][],
            });
          }
        });

        draw.on('change', () => {
          if (drawModeRef.current === 'select' || drawModeRef.current === 'edit_building') {
            const snapshot = draw.getSnapshot();
            const lastPoly = [...snapshot].reverse().find((f) => f.geometry.type === 'Polygon');
            if (lastPoly && lastPoly.geometry.type === 'Polygon') {
              onDraftPolygonChange({
                type: 'Polygon',
                coordinates: lastPoly.geometry.coordinates as number[][][],
              });
            }
          }
        });

        drawRef.current = draw;
        setMapReady(true);
      });

      map.on('click', async (e) => {
        if (drawModeRef.current !== 'osm_pick') return;
        setPickMessage('Querying OpenStreetMap building footprint...');
        try {
          const ctx = await api.getOsmContextAtPoint(e.lngLat.lat, e.lngLat.lng, 60);
          const bldgs = ctx.buildings || [];
          if (bldgs.length === 0) {
            setPickMessage('No documented OSM building found at that point. Try Draw Polygon.');
            setTimeout(() => setPickMessage(null), 3500);
            return;
          }
          let chosen = bldgs[0];
          let minD = Infinity;
          for (const b of bldgs) {
            const ring = b.geometry.coordinates[0];
            const cx = ring.reduce((s: number, p: number[]) => s + p[0], 0) / ring.length;
            const cy = ring.reduce((s: number, p: number[]) => s + p[1], 0) / ring.length;
            const d = Math.hypot(cx - e.lngLat.lng, cy - e.lngLat.lat);
            if (d < minD) {
              minD = d;
              chosen = b;
            }
          }
          setPickMessage(`Selected: ${chosen.name}`);
          setTimeout(() => setPickMessage(null), 2500);
          onOsmBuildingPicked(chosen.name, chosen.geometry);
        } catch (err: any) {
          setPickMessage(`OSM lookup failed: ${err.message}`);
          setTimeout(() => setPickMessage(null), 3500);
        }
      });

      mapRef.current = map;
      return () => {
        drawRef.current?.stop();
        map.remove();
        mapRef.current = null;
        drawRef.current = null;
      };
    }, []);

    // Sync draw mode
    useEffect(() => {
      const draw = drawRef.current;
      if (!draw || !mapReady) return;
      if (drawMode === 'polygon' || drawMode === 'rectangle' || drawMode === 'select') {
        draw.setMode(drawMode);
      } else {
        draw.setMode('static');
      }
      if (mapRef.current) {
        mapRef.current.getCanvas().style.cursor =
          drawMode === 'osm_pick' || drawMode === 'edit_building' ? 'crosshair' : '';
      }
    }, [drawMode, mapReady]);

    // Sync basemap, terrain, color shading mode, and layer visibility
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;

      const setVis = (id: string, visible: boolean) => {
        if (map.getLayer(id)) {
          map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
        }
      };

      setVis('basemap-satellite', layers.basemap === 'satellite' || layers.basemap === 'hybrid');
      setVis('basemap-hybrid-roads', layers.basemap === 'hybrid');
      setVis('basemap-hybrid-labels', layers.basemap === 'hybrid');
      setVis('basemap-osm', layers.basemap === 'streets');

      if (layers.terrain3d) {
        map.setTerrain({ source: 'terrarium-dem', exaggeration: 1.25 });
      } else {
        map.setTerrain(null);
      }

      const colorExpr: any =
        layers.buildingColorMode === 'confidence'
          ? [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'confidence'], 0.5],
              0.35,
              '#f87171',
              0.6,
              '#fbbf24',
              0.85,
              '#34d399',
            ]
          : ['match', ['get', 'source_type'], 'fused', '#38bdf8', 'osm_documented', '#34d399', '#fbbf24'];

      if (map.getLayer('cv-buildings-2d')) {
        map.setPaintProperty('cv-buildings-2d', 'fill-color', colorExpr);
      }
      if (map.getLayer('cv-buildings-3d')) {
        map.setPaintProperty('cv-buildings-3d', 'fill-extrusion-color', colorExpr);
      }

      if (map.getLayer('cv-mask-overlay-layer')) {
        map.setLayoutProperty(
          'cv-mask-overlay-layer',
          'visibility',
          layers.showSegmentationOverlay ? 'visible' : 'none'
        );
        map.setPaintProperty('cv-mask-overlay-layer', 'raster-opacity', layers.overlayOpacity);
      }

      setVis('saved-aois-fill', layers.showAois);
      setVis('saved-aois-outline', layers.showAois);
      setVis('cv-buildings-2d', layers.showDetectedBuildings && !layers.buildings3d);
      setVis('cv-buildings-3d', layers.showDetectedBuildings && layers.buildings3d);
      setVis('osm-roads-line', layers.showRoads);
      setVis('osm-points-circle', layers.showEntrancesUtilities);
      setVis('evac-links-line', layers.showEvacuationRoutes);
    }, [layers, mapReady]);

    // Sync draft building boundary GeoJSON so box/picked footprints always highlight cleanly
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;
      if (!map.getSource('draft-boundary')) {
        map.addSource('draft-boundary', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'draft-boundary-fill',
          type: 'fill',
          source: 'draft-boundary',
          paint: {
            'fill-color': '#e85d2a',
            'fill-opacity': 0.22,
          },
        });
        map.addLayer({
          id: 'draft-boundary-outline',
          type: 'line',
          source: 'draft-boundary',
          paint: {
            'line-color': '#e85d2a',
            'line-width': 2.5,
            'line-dasharray': [2, 1.5],
          },
        });
      }
      const src = map.getSource('draft-boundary') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData(
        draftPolygon
          ? {
              type: 'FeatureCollection',
              features: [{ type: 'Feature', properties: {}, geometry: draftPolygon }],
            }
          : { type: 'FeatureCollection', features: [] }
      );
    }, [draftPolygon, mapReady]);

    // Sync saved AOIs GeoJSON
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;
      const src = map.getSource('saved-aois') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData({
        type: 'FeatureCollection',
        features: aois.map((a) => ({
          type: 'Feature',
          properties: { id: a.id, name: a.name, selected: a.id === selectedAoiId },
          geometry: a.geometry,
        })),
      });
    }, [aois, selectedAoiId, mapReady]);

    // Sync analysis run features + georeferenced segmentation mask overlay onto MapLibre
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;
      const bSrc = map.getSource('cv-buildings') as maplibregl.GeoJSONSource | undefined;
      const rSrc = map.getSource('osm-roads') as maplibregl.GeoJSONSource | undefined;
      const pSrc = map.getSource('osm-points') as maplibregl.GeoJSONSource | undefined;
      const eSrc = map.getSource('evac-links') as maplibregl.GeoJSONSource | undefined;

      if (map.getLayer('cv-mask-overlay-layer')) {
        map.removeLayer('cv-mask-overlay-layer');
      }
      if (map.getSource('cv-mask-overlay')) {
        map.removeSource('cv-mask-overlay');
      }

      if (!activeRun) {
        const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
        bSrc?.setData(empty);
        rSrc?.setData(empty);
        pSrc?.setData(empty);
        eSrc?.setData(empty);
        return;
      }

      if (activeRun.mask_preview_url && activeRun.imagery?.bounds_wgs84) {
        const b = activeRun.imagery.bounds_wgs84;
        map.addSource('cv-mask-overlay', {
          type: 'image',
          url: resolveAssetUrl(activeRun.mask_preview_url),
          coordinates: [
            [b.west, b.north],
            [b.east, b.north],
            [b.east, b.south],
            [b.west, b.south],
          ],
        });
        map.addLayer(
          {
            id: 'cv-mask-overlay-layer',
            type: 'raster',
            source: 'cv-mask-overlay',
            layout: { visibility: layers.showSegmentationOverlay ? 'visible' : 'none' },
            paint: { 'raster-opacity': layers.overlayOpacity, 'raster-fade-duration': 0 },
          },
          'saved-aois-fill'
        );
      }

      const twin = activeRun.reconstruction_3d;
      bSrc?.setData({
        type: 'FeatureCollection',
        features: (twin.buildings || []).map((b) => ({
          type: 'Feature',
          properties: {
            id: b.id,
            label: b.label,
            source_type: b.source_type,
            height_m: b.extruded_height_m,
            confidence: b.confidence ?? 0.65,
          },
          geometry: { type: 'Polygon', coordinates: [b.footprint_lonlat] },
        })),
      });

      rSrc?.setData({
        type: 'FeatureCollection',
        features: (twin.roads || []).map((r) => ({
          type: 'Feature',
          properties: { name: r.name, highway: r.highway },
          geometry: r.geometry,
        })),
      });

      const pointFeatures: GeoJSON.Feature[] = [
        ...(twin.entrances_exits || []).map((p) => ({
          type: 'Feature' as const,
          properties: { label: p.label, category: p.category },
          geometry: p.geometry,
        })),
        ...(twin.utilities || [])
          .filter((u) => u.geometry.type === 'Point')
          .map((u) => ({
            type: 'Feature' as const,
            properties: { label: u.label, category: 'utility' },
            geometry: u.geometry as GeoJSON.Point,
          })),
      ];
      pSrc?.setData({ type: 'FeatureCollection', features: pointFeatures });

      eSrc?.setData({
        type: 'FeatureCollection',
        features: (twin.evacuation_links || []).map((l) => ({
          type: 'Feature',
          properties: { label: l.building_label, distance_m: l.distance_m },
          geometry: l.geometry,
        })),
      });
    }, [activeRun, mapReady]);

    // Render live GPS position & accuracy radius ring on the map
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !mapReady) return;

      const accuracySrcId = 'gps-accuracy-source';
      const pointSrcId = 'gps-point-source';

      if (!map.getSource(accuracySrcId)) {
        map.addSource(accuracySrcId, {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'gps-accuracy-fill',
          type: 'fill',
          source: accuracySrcId,
          paint: { 'fill-color': '#e85d2a', 'fill-opacity': 0.14 },
        });
        map.addLayer({
          id: 'gps-accuracy-line',
          type: 'line',
          source: accuracySrcId,
          paint: {
            'line-color': '#e85d2a',
            'line-width': 1.25,
            'line-opacity': 0.65,
            'line-dasharray': [2, 2],
          },
        });
      }

      if (!map.getSource(pointSrcId)) {
        map.addSource(pointSrcId, {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        map.addLayer({
          id: 'gps-point-halo',
          type: 'circle',
          source: pointSrcId,
          paint: {
            'circle-radius': 13,
            'circle-color': '#e85d2a',
            'circle-opacity': 0.25,
          },
        });
        map.addLayer({
          id: 'gps-point-dot',
          type: 'circle',
          source: pointSrcId,
          paint: {
            'circle-radius': 6.5,
            'circle-color': '#e85d2a',
            'circle-stroke-color': '#f4f3ee',
            'circle-stroke-width': 2.5,
          },
        });
      }

      const accSrc = map.getSource(accuracySrcId) as maplibregl.GeoJSONSource | undefined;
      const ptSrc = map.getSource(pointSrcId) as maplibregl.GeoJSONSource | undefined;

      if (!gpsLocation) {
        accSrc?.setData({ type: 'FeatureCollection', features: [] });
        ptSrc?.setData({ type: 'FeatureCollection', features: [] });
        return;
      }

      accSrc?.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: createCirclePolygon(gpsLocation.lon, gpsLocation.lat, gpsLocation.accuracyM),
          },
        ],
      });
      ptSrc?.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [gpsLocation.lon, gpsLocation.lat] },
          },
        ],
      });
    }, [gpsLocation, mapReady]);

    return (
      <div style={{ width: '100%', height: '100%', position: 'relative' }}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        <div className="floating-map-hud" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>
            LAT {hudCoords.lat.toFixed(6)} · LON {hudCoords.lon.toFixed(6)} · Z {hudCoords.zoom.toFixed(1)} · PITCH{' '}
            {hudCoords.pitch.toFixed(0)}°
          </span>
          {gpsLocation && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                color: '#f8b49b',
                borderLeft: '1px solid var(--border)',
                paddingLeft: 10,
              }}
            >
              <span className="status-dot" style={{ background: '#e85d2a', animation: gpsActive ? 'pulseDot 1.2s ease-in-out infinite' : 'none' }} />
              GPS ±{Math.round(gpsLocation.accuracyM)}m
            </span>
          )}
        </div>
        {onRecenterGps && (
          <button
            type="button"
            className={`btn ${gpsActive ? 'btn-active' : ''}`}
            onClick={onRecenterGps}
            title={gpsLocation ? 'Center map on live GPS location' : 'Start live GPS tracking'}
            aria-label="Center map on live GPS location"
            style={{
              position: 'absolute',
              bottom: 14,
              right: 14,
              zIndex: 12,
              padding: '8px 11px',
              boxShadow: 'var(--shadow-sm)',
              background: gpsActive ? 'rgba(232, 93, 42, 0.22)' : 'rgba(21, 22, 25, 0.94)',
              borderColor: gpsActive ? 'var(--border-accent)' : 'var(--border-strong)',
            }}
          >
            <LocateFixed size={15} color={gpsActive ? '#e85d2a' : '#f4f3ee'} />
            <span style={{ fontSize: 11.5 }}>{gpsActive ? 'Live GPS' : 'Locate Me'}</span>
          </button>
        )}
        {pickMessage && (
          <div
            style={{
              position: 'absolute',
              top: 16,
              left: '50%',
              transform: 'translateX(-50%)',
              background: '#151619',
              border: '1px solid #e85d2a',
              padding: '8px 14px',
              borderRadius: 8,
              zIndex: 25,
            }}
          >
            {pickMessage}
          </div>
        )}
      </div>
    );
  }
);
