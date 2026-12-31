import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

import { api, isBackendOnline } from './api/client';
import { buildClientSideAnalysisRun, createBoxPolygon } from './api/standalone';
import { CoordinateSearchPanel, type DrawMode } from './components/CoordinateSearchPanel';
import { LayerControlPanel } from './components/LayerControlPanel';
import { MapCanvas, type MapCanvasHandle } from './components/MapCanvas';
import { getMasterPipelinePrefs, MasterAdminPanel } from './components/MasterAdminPanel';
import { TopBar, type AppView } from './components/TopBar';
import type { AOI, AnalysisRun, AsyncJobStatus, GeoJSONPolygon, GpsFix, MapLayerState, Project } from './types/geospatial';

const DigitalTwinViewer = lazy(() =>
  import('./components/DigitalTwinViewer').then((m) => ({ default: m.DigitalTwinViewer }))
);

export default function App() {
  const mapRef = useRef<MapCanvasHandle | null>(null);

  const [activeView, setActiveView] = useState<AppView>('map');
  const [backendConnected, setBackendConnected] = useState<boolean>(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [aois, setAois] = useState<AOI[]>([]);
  const [selectedAoi, setSelectedAoi] = useState<AOI | null>(null);

  const [drawMode, setDrawMode] = useState<DrawMode>('static');
  const [draftPolygon, setDraftPolygon] = useState<GeoJSONPolygon | null>(null);
  const [draftSource, setDraftSource] = useState<'user_drawn' | 'osm_selected' | 'coordinate_box'>('user_drawn');
  const [aoiName, setAoiName] = useState<string>('Selected Building');
  const [activeRun, setActiveRun] = useState<AnalysisRun | null>(null);

  const [modeling, setModeling] = useState(false);
  const [modelJob, setModelJob] = useState<AsyncJobStatus | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const gpsWatchRef = useRef<number | null>(null);
  const gpsHasFlownRef = useRef<boolean>(false);
  const [gpsLocation, setGpsLocation] = useState<GpsFix | null>(null);
  const [gpsActive, setGpsActive] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  function stopGpsTracking() {
    if (gpsWatchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    setGpsActive(false);
  }

  function startGpsTracking() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('GPS / Geolocation is not supported in this browser.');
      return;
    }
    setGpsError(null);
    gpsHasFlownRef.current = false;
    setGpsActive(true);

    if (gpsWatchRef.current !== null) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
    }

    gpsWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const fix: GpsFix = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: pos.coords.accuracy || 15,
          heading: pos.coords.heading,
          speedMps: pos.coords.speed,
          timestamp: pos.timestamp,
        };
        setGpsLocation(fix);
        setGpsError(null);
        if (!gpsHasFlownRef.current) {
          gpsHasFlownRef.current = true;
          mapRef.current?.flyTo(fix.lat, fix.lon, 18.2);
        }
      },
      (err) => {
        stopGpsTracking();
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Allow location access in browser settings.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError('GPS position unavailable on this device.');
        } else {
          setGpsError('GPS request timed out. Try again outdoors or check location settings.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );
  }

  function handleToggleGps() {
    if (gpsActive) {
      stopGpsTracking();
    } else {
      startGpsTracking();
    }
  }

  function handleRecenterGps() {
    if (gpsLocation && gpsActive) {
      mapRef.current?.flyTo(gpsLocation.lat, gpsLocation.lon, 18.2);
    } else {
      startGpsTracking();
    }
  }

  function handleFrameGpsLocation() {
    if (!gpsLocation) return;
    const poly = createBoxPolygon(gpsLocation.lat, gpsLocation.lon, 75);
    setDraftPolygon(poly);
    setDraftSource('coordinate_box');
    setAoiName(`My Location (${gpsLocation.lat.toFixed(4)}, ${gpsLocation.lon.toFixed(4)})`);
    mapRef.current?.flyTo(gpsLocation.lat, gpsLocation.lon, 18.2);
  }

  useEffect(() => {
    return () => {
      if (gpsWatchRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchRef.current);
      }
    };
  }, []);

  const [layers, setLayers] = useState<MapLayerState>({
    basemap: 'hybrid',
    terrain3d: true,
    buildings3d: true,
    buildingColorMode: 'provenance',
    showSegmentationOverlay: false,
    overlayOpacity: 0.55,
    showAois: true,
    showDetectedBuildings: true,
    showRoads: false,
    showEntrancesUtilities: false,
    showEvacuationRoutes: false,
  });

  async function loadProjects() {
    let list = await api.listProjects();
    if (list.length === 0) {
      const created = await api.createProject({
        name: 'Default Geospatial Workspace',
        description: 'Single-operator 3D building modeling workspace',
        center_lat: 37.422,
        center_lon: -122.0841,
      });
      list = [created];
    }
    setProjects(list);
    setSelectedProjectId((prev) => prev || list[0].id);
  }

  async function initWorkspace() {
    try {
      await api.activateMasterSession();
      setBackendConnected(true);
    } catch {
      // Gracefully operate in standalone browser mode with zero blocking error
      setBackendConnected(false);
    }
    try {
      await loadProjects();
    } catch {
      // Ignore transient startup errors
    }
  }

  useEffect(() => {
    void initWorkspace();
  }, []);

  useEffect(() => {
    if (!selectedProjectId) {
      setAois([]);
      return;
    }
    api
      .listProjectAois(selectedProjectId)
      .then((list) => {
        setAois(list);
        if (list.length > 0 && !selectedAoi) {
          setSelectedAoi(list[0]);
          api
            .listAoiRuns(list[0].id)
            .then((runs) => {
              if (runs.length > 0) setActiveRun(runs[0]);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [selectedProjectId, backendConnected]);

  async function pollJobUntilDone(jobId: string): Promise<AsyncJobStatus> {
    while (true) {
      const job = await api.getJob(jobId);
      setModelJob(job);
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
        return job;
      }
      await new Promise((resolve) => setTimeout(resolve, 1400));
    }
  }

  async function run3DModelPipeline(targetAoi: AOI) {
    setModeling(true);
    setModelError(null);
    try {
      if (!isBackendOnline()) {
        setModelJob({
          job_id: `local-${Date.now()}`,
          job_type: 'aoi_preview',
          target_id: targetAoi.id,
          status: 'running',
          stage: 'overpass',
          progress_pct: 45,
          message: 'Fetching OpenStreetMap 3D footprints...',
          cancel_requested: false,
          result: null,
          error: null,
        });
        const previewRun = await buildClientSideAnalysisRun(targetAoi);
        setModelJob({
          job_id: previewRun.id,
          job_type: 'aoi_preview',
          target_id: targetAoi.id,
          status: 'completed',
          stage: 'done',
          progress_pct: 100,
          message: '3D preview ready.',
          cancel_requested: false,
          result: previewRun,
          error: null,
        });
        setActiveRun(previewRun);
        setActiveView('twin3d');
        return;
      }

      let zoomLevel = 18;
      let probThreshold = 0.4371;
      try {
        const cfg = await api.getAdminConfig();
        zoomLevel = cfg?.geospatial?.default_tile_zoom ?? 18;
        probThreshold = cfg?.ml_and_llm?.cv_probability_threshold ?? 0.4371;
      } catch {
        // Fallback to safe defaults if config lookup is unavailable
      }
      const prefs = getMasterPipelinePrefs();
      const queued = await api.runAnalysisAsync(targetAoi.id, {
        zoom_level: zoomLevel,
        probability_threshold: probThreshold,
        model_variant: prefs.modelVariant,
        reconstruction_mode: prefs.reconstructionMode,
        include_llm_report: true,
      });
      setModelJob({
        job_id: queued.job_id,
        job_type: 'aoi_analysis',
        target_id: targetAoi.id,
        status: 'queued',
        stage: 'queued',
        progress_pct: 5,
        message: 'Queued 3D visual model generation...',
        cancel_requested: false,
        result: null,
        error: null,
      });
      const finalJob = await pollJobUntilDone(queued.job_id);
      if (finalJob.status === 'cancelled') {
        setModelError('3D model generation was cancelled.');
        return;
      }
      if (finalJob.status === 'failed') {
        throw new Error(finalJob.message || finalJob.error || '3D model generation failed');
      }
      const run = finalJob.result as AnalysisRun;
      setActiveRun(run);
      setActiveView('twin3d');
    } catch (err: any) {
      setModelError(err?.message || 'Unable to generate 3D visual model');
    } finally {
      setModeling(false);
    }
  }

  async function handleCreate3DModel(
    nameOverride?: string,
    polyOverride?: GeoJSONPolygon,
    sourceOverride?: 'user_drawn' | 'osm_selected' | 'coordinate_box'
  ) {
    setModelError(null);
    const polyToSave = polyOverride || draftPolygon;

    if (polyToSave) {
      let projectId = selectedProjectId || projects[0]?.id;
      if (!projectId) {
        await loadProjects();
        return;
      }
      const cleanName = (nameOverride || aoiName || 'Selected Building').trim();
      const created = await api.createAoi({
        project_id: projectId,
        name: cleanName,
        source: sourceOverride || draftSource,
        geometry: polyToSave,
      });
      setAois((prev) => [created, ...prev]);
      setSelectedAoi(created);
      setDraftPolygon(null);
      setDrawMode('static');
      mapRef.current?.clearDrawings();
      mapRef.current?.flyTo(created.centroid_lat, created.centroid_lon, 18.2);
      await run3DModelPipeline(created);
      return;
    }

    if (selectedAoi) {
      await run3DModelPipeline(selectedAoi);
    }
  }

  async function handleCancelJob() {
    if (!modelJob?.job_id) return;
    try {
      await api.cancelJob(modelJob.job_id);
      setModelJob((prev) => (prev ? { ...prev, cancel_requested: true, message: 'Cancelling...' } : prev));
    } catch (err: any) {
      setModelError(err?.message || 'Failed to cancel job');
    }
  }

  async function handleRetryJob() {
    if (!modelJob?.job_id) return;
    setModeling(true);
    setModelError(null);
    try {
      const retried = await api.retryJob(modelJob.job_id);
      const finalJob = await pollJobUntilDone(retried.job_id);
      if (finalJob.status === 'failed') {
        throw new Error(finalJob.message || finalJob.error || 'Retry failed');
      }
      if (finalJob.status === 'completed') {
        setActiveRun(finalJob.result as AnalysisRun);
        setActiveView('twin3d');
      }
    } catch (err: any) {
      setModelError(err?.message || 'Retry failed');
    } finally {
      setModeling(false);
    }
  }

  async function handleDeleteAoi(aoiId: string) {
    await api.deleteAoi(aoiId);
    setAois((prev) => prev.filter((a) => a.id !== aoiId));
    if (selectedAoi?.id === aoiId) {
      setSelectedAoi(null);
      setActiveRun(null);
    }
  }

  function handleSelectAoi(aoi: AOI) {
    setSelectedAoi(aoi);
    setDraftPolygon(null);
    setAoiName(aoi.name);
    mapRef.current?.flyTo(aoi.centroid_lat, aoi.centroid_lon, 18);
    api
      .listAoiRuns(aoi.id)
      .then((runs) => {
        setActiveRun(runs.length > 0 ? runs[0] : null);
      })
      .catch(() => setActiveRun(null));
  }

  return (
    <div className="app-shell">
      <TopBar
        activeView={activeView}
        onViewChange={setActiveView}
        hasModel={Boolean(activeRun)}
        isModeling={modeling}
        backendConnected={backendConnected}
      />

      <main className="workspace">
        {activeView === 'map' && (
          <aside className="sidebar-left">
            <CoordinateSearchPanel
              drawMode={drawMode}
              onDrawModeChange={setDrawMode}
              onFlyTo={(lat, lon, z) => mapRef.current?.flyTo(lat, lon, z)}
              onDraftPolygonChange={(poly, suggestedName, src) => {
                setDraftPolygon(poly);
                if (suggestedName) setAoiName(suggestedName);
                if (src) setDraftSource(src);
                if (!poly) mapRef.current?.clearDrawings();
              }}
              draftPolygon={draftPolygon}
              aoiName={aoiName}
              onAoiNameChange={setAoiName}
              aois={aois}
              selectedAoi={selectedAoi}
              onSelectAoi={handleSelectAoi}
              onDeleteAoi={handleDeleteAoi}
              onCreate3DModel={handleCreate3DModel}
              modeling={modeling}
              modelJob={modelJob}
              modelError={modelError}
              onCancelJob={handleCancelJob}
              onRetryJob={handleRetryJob}
              hasActiveModel={Boolean(activeRun)}
              onOpen3DModel={() => setActiveView('twin3d')}
              gpsLocation={gpsLocation}
              gpsActive={gpsActive}
              gpsError={gpsError}
              onToggleGps={handleToggleGps}
              onFrameGpsLocation={handleFrameGpsLocation}
            />
          </aside>
        )}

        <section className="stage-center">
          <div style={{ width: '100%', height: '100%', display: activeView === 'map' ? 'block' : 'none' }}>
            <MapCanvas
              ref={mapRef}
              layers={layers}
              drawMode={drawMode}
              aois={aois}
              selectedAoiId={selectedAoi?.id || null}
              draftPolygon={draftPolygon}
              activeRun={activeRun}
              onDraftPolygonChange={(poly) => {
                setDraftPolygon(poly);
                if (poly) setDraftSource('user_drawn');
              }}
              onStartBuildingEdit={(_b, poly) => {
                if (poly) {
                  setDraftPolygon(poly);
                  setDraftSource('user_drawn');
                }
              }}
              onOsmBuildingPicked={(name, poly) => {
                setDraftPolygon(poly);
                setDraftSource('osm_selected');
                setAoiName(name);
                setDrawMode('static');
                void handleCreate3DModel(name, poly, 'osm_selected');
              }}
              onSelectAoi={handleSelectAoi}
              gpsLocation={gpsLocation}
              gpsActive={gpsActive}
              onRecenterGps={handleRecenterGps}
            />
            <LayerControlPanel
              layers={layers}
              onChange={setLayers}
              onResetNorth={() => mapRef.current?.resetNorth()}
              onTilt3D={() => mapRef.current?.setPitch(55)}
              onTopDown={() => mapRef.current?.setPitch(0)}
            />
          </div>

          {activeView === 'twin3d' && activeRun && (
            <div style={{ width: '100%', height: '100%', position: 'relative' }}>
              <button
                type="button"
                className="btn"
                onClick={() => setActiveView('map')}
                style={{
                  position: 'absolute',
                  top: 14,
                  right: 16,
                  zIndex: 20,
                  background: 'rgba(21, 22, 25, 0.94)',
                  borderColor: 'var(--border-strong)',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <ArrowLeft size={14} /> Back to Map
              </button>
              <Suspense
                fallback={
                  <div className="mono-meta" style={{ padding: 24 }}>
                    Loading 3D Visual Model...
                  </div>
                }
              >
                <DigitalTwinViewer run={activeRun} />
              </Suspense>
            </div>
          )}

          {activeView === 'admin' && <MasterAdminPanel />}
        </section>
      </main>
    </div>
  );
}
