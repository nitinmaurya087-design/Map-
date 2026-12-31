import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Box,
  Crosshair,
  Loader2,
  LocateFixed,
  LocateOff,
  MapPin,
  MousePointer,
  Navigation,
  Pentagon,
  Play,
  RotateCcw,
  Search,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';

import { api } from '../api/client';
import type { AOI, AsyncJobStatus, GeoJSONPolygon, GeocodeResult, GpsFix } from '../types/geospatial';

export type DrawMode = 'static' | 'polygon' | 'rectangle' | 'select' | 'osm_pick' | 'edit_building';

interface CoordinateSearchPanelProps {
  drawMode: DrawMode;
  onDrawModeChange: (mode: DrawMode) => void;
  onFlyTo: (lat: number, lon: number, zoom?: number) => void;
  onDraftPolygonChange: (
    poly: GeoJSONPolygon | null,
    suggestedName?: string,
    source?: 'user_drawn' | 'osm_selected' | 'coordinate_box'
  ) => void;
  draftPolygon: GeoJSONPolygon | null;
  aoiName: string;
  onAoiNameChange: (name: string) => void;
  aois: AOI[];
  selectedAoi: AOI | null;
  onSelectAoi: (aoi: AOI) => void;
  onDeleteAoi: (aoiId: string) => Promise<void>;
  onCreate3DModel: (
    nameOverride?: string,
    polyOverride?: GeoJSONPolygon,
    sourceOverride?: 'user_drawn' | 'osm_selected' | 'coordinate_box'
  ) => Promise<void>;
  modeling: boolean;
  modelJob: AsyncJobStatus | null;
  modelError: string | null;
  onCancelJob: () => Promise<void>;
  onRetryJob: () => Promise<void>;
  hasActiveModel: boolean;
  onOpen3DModel: () => void;
  gpsLocation: GpsFix | null;
  gpsActive: boolean;
  gpsError: string | null;
  onToggleGps: () => void;
  onFrameGpsLocation: () => void;
}

export function CoordinateSearchPanel({
  drawMode,
  onDrawModeChange,
  onFlyTo,
  onDraftPolygonChange,
  draftPolygon,
  aoiName,
  onAoiNameChange,
  aois,
  selectedAoi,
  onSelectAoi,
  onDeleteAoi,
  onCreate3DModel,
  modeling,
  modelJob,
  modelError,
  onCancelJob,
  onRetryJob,
  hasActiveModel,
  onOpen3DModel,
  gpsLocation,
  gpsActive,
  gpsError,
  onToggleGps,
  onFrameGpsLocation,
}: CoordinateSearchPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);

  const [latInput, setLatInput] = useState('37.422000');
  const [lonInput, setLonInput] = useState('-122.084100');
  const [coordError, setCoordError] = useState<string | null>(null);

  useEffect(() => {
    if (gpsLocation) {
      setLatInput(gpsLocation.lat.toFixed(6));
      setLonInput(gpsLocation.lon.toFixed(6));
    }
  }, [gpsLocation]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setCoordError(null);
    try {
      const res = await api.searchPlaces(searchQuery.trim());
      setSearchResults(res.results);
      if (res.results.length === 0) {
        setCoordError('No matching locations found.');
      }
    } catch (err: any) {
      setCoordError(err.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function handleNavigate(createBoundary: boolean) {
    setCoordError(null);
    const raw = `${latInput.trim()}, ${lonInput.trim()}`;
    try {
      const res = await api.validateCoords(raw, 75);
      onFlyTo(res.latitude, res.longitude, 18.2);
      if (createBoundary) {
        onDraftPolygonChange(
          res.suggested_aoi_polygon,
          `Building Area (${res.latitude.toFixed(4)}, ${res.longitude.toFixed(4)})`,
          'coordinate_box'
        );
      }
    } catch (err: any) {
      setCoordError(err.message || 'Invalid latitude or longitude coordinates');
    }
  }

  async function handleSelectSearchResult(r: GeocodeResult) {
    setSearchResults([]);
    setLatInput(r.latitude.toFixed(6));
    setLonInput(r.longitude.toFixed(6));
    const shortName = r.display_name.split(',')[0].trim();
    onAoiNameChange(shortName);
    onFlyTo(r.latitude, r.longitude, 18.2);
    try {
      const res = await api.validateCoords(`${r.latitude}, ${r.longitude}`, 75);
      onDraftPolygonChange(res.suggested_aoi_polygon, shortName, 'coordinate_box');
    } catch {
      // Flying to location still works even if suggested polygon validation fails
    }
  }

  const activeBoundaryName = draftPolygon ? aoiName : selectedAoi?.name || aoiName;
  const canCreateModel = Boolean(draftPolygon || selectedAoi);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* 01. Location Search & Coordinates */}
      <div className="panel-section">
        <h2 className="panel-title">
          <span>
            <span className="step-index">01</span>Site Location
          </span>
        </h2>

        <form onSubmit={handleSearch} className="field-row" style={{ marginBottom: 10 }}>
          <input
            className="input"
            placeholder="Search address, building, or city..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary"
            style={{ padding: '0 12px', flexShrink: 0 }}
            disabled={searching}
            aria-label="Search location"
          >
            {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="search-dropdown">
            {searchResults.map((r, idx) => (
              <div key={idx} className="search-item" onClick={() => handleSelectSearchResult(r)}>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  {r.display_name.split(',')[0]}
                </div>
                <div className="mono-meta" style={{ marginTop: 2, lineHeight: 1.35 }}>
                  {r.display_name}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="field-row" style={{ marginTop: 2 }}>
          <div style={{ flex: 1 }}>
            <label className="field-label" htmlFor="coord-lat">
              Latitude
            </label>
            <input
              id="coord-lat"
              className="input input-mono"
              aria-label="Latitude"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              placeholder="37.4220"
            />
          </div>
          <div style={{ flex: 1 }}>
            <label className="field-label" htmlFor="coord-lon">
              Longitude
            </label>
            <input
              id="coord-lon"
              className="input input-mono"
              aria-label="Longitude"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              placeholder="-122.0841"
            />
          </div>
        </div>
        <div className="field-row" style={{ marginBottom: 8 }}>
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => handleNavigate(false)}>
            <Navigation size={13} /> Jump
          </button>
          <button type="button" className="btn" style={{ flex: 1 }} onClick={() => handleNavigate(true)}>
            <Box size={13} /> Jump &amp; Frame
          </button>
        </div>

        <div className="field-row" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`btn ${gpsActive ? 'btn-active' : ''}`}
            style={{ flex: 1 }}
            onClick={onToggleGps}
          >
            {gpsActive ? <LocateOff size={13} /> : <LocateFixed size={13} />}
            {gpsActive ? 'Stop Live GPS' : 'Live GPS'}
          </button>
          {gpsLocation && (
            <button type="button" className="btn" style={{ flex: 1 }} onClick={onFrameGpsLocation}>
              <Crosshair size={13} /> Frame My Spot
            </button>
          )}
        </div>

        {gpsLocation && (
          <div
            className="mono-meta"
            style={{
              marginTop: 8,
              padding: '7px 10px',
              background: 'var(--bg-input)',
              border: '1px solid var(--border-accent)',
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              color: 'var(--text-primary)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                className="status-dot"
                style={{
                  background: 'var(--accent)',
                  animation: gpsActive ? 'pulseDot 1.2s ease-in-out infinite' : 'none',
                }}
              />
              {gpsActive ? 'LIVE GPS' : 'LAST FIX'}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              ±{Math.round(gpsLocation.accuracyM)}m
              {typeof gpsLocation.speedMps === 'number' && gpsLocation.speedMps > 0.3
                ? ` · ${(gpsLocation.speedMps * 3.6).toFixed(1)} km/h`
                : ''}
              {typeof gpsLocation.heading === 'number' && Number.isFinite(gpsLocation.heading)
                ? ` · ${Math.round(gpsLocation.heading)}°`
                : ''}
            </span>
          </div>
        )}

        {(gpsError || coordError) && <div className="error-banner">{gpsError || coordError}</div>}
      </div>

      {/* 02. Building Selection & Footprint Drawing */}
      <div className="panel-section">
        <h2 className="panel-title">
          <span>
            <span className="step-index">02</span>Footprint Tools
          </span>
        </h2>

        <div className="tool-grid" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className={`btn tool-btn ${drawMode === 'static' ? 'btn-active' : ''}`}
            onClick={() => onDrawModeChange('static')}
          >
            <MousePointer size={13} /> Pan Map
          </button>
          <button
            type="button"
            className={`btn tool-btn ${drawMode === 'osm_pick' ? 'btn-active' : ''}`}
            onClick={() => onDrawModeChange('osm_pick')}
            title="Click any building or apartment complex directly on the map"
          >
            <Crosshair size={13} /> Pick Building
          </button>
          <button
            type="button"
            className={`btn tool-btn ${drawMode === 'polygon' ? 'btn-active' : ''}`}
            onClick={() => onDrawModeChange('polygon')}
            title="Click points on the map to outline your building complex"
          >
            <Pentagon size={13} /> Polygon
          </button>
          <button
            type="button"
            className={`btn tool-btn ${drawMode === 'rectangle' ? 'btn-active' : ''}`}
            onClick={() => onDrawModeChange('rectangle')}
            title="Drag a box around the desired building area"
          >
            <Square size={13} /> Rectangle
          </button>
        </div>

        {canCreateModel ? (
          <div className="card selected" style={{ marginBottom: 0 }}>
            <div
              className="mono-meta"
              style={{
                color: 'var(--accent)',
                textTransform: 'uppercase',
                letterSpacing: '0.07em',
                fontWeight: 600,
                marginBottom: 7,
              }}
            >
              {draftPolygon ? 'Draft Boundary Ready' : 'Selected Footprint'}
            </div>

            <input
              className="input"
              style={{ marginBottom: 8 }}
              value={activeBoundaryName}
              onChange={(e) => onAoiNameChange(e.target.value)}
              placeholder="Name this building or complex..."
              disabled={modeling}
            />

            {selectedAoi && !draftPolygon && (
              <div className="mono-meta" style={{ marginBottom: 10 }}>
                {Math.round(selectedAoi.area_sqm)} m² &middot; {selectedAoi.centroid_lat.toFixed(5)},{' '}
                {selectedAoi.centroid_lon.toFixed(5)}
              </div>
            )}

            <div className="field-row" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1, padding: '8px 12px' }}
                disabled={modeling}
                onClick={() => onCreate3DModel()}
              >
                {modeling ? (
                  <>
                    <Loader2 size={14} className="spin" /> Generating...
                  </>
                ) : (
                  <>
                    <Play size={13} fill="currentColor" /> Generate 3D Model
                  </>
                )}
              </button>
              {draftPolygon && !modeling && (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => onDraftPolygonChange(null)}
                  title="Clear draft boundary"
                >
                  Clear
                </button>
              )}
            </div>

            {hasActiveModel && !draftPolygon && !modeling && (
              <button
                type="button"
                className="btn"
                style={{ width: '100%', marginTop: 7 }}
                onClick={onOpen3DModel}
              >
                <span>Open Existing 3D Model</span>
                <ArrowUpRight size={13} />
              </button>
            )}
          </div>
        ) : (
          <div className="empty-hint">
            Search a location, pick a building directly on the map, or trace a polygon to generate its 3D massing model.
          </div>
        )}

        {modeling && modelJob && (
          <div className="card" style={{ marginTop: 10, marginBottom: 0 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 11.5,
                marginBottom: 7,
                gap: 8,
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>
                {modelJob.message || 'Building 3D visual model...'}
              </span>
              <span className="mono-meta" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                {modelJob.progress_pct}%
              </span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.max(8, modelJob.progress_pct)}%` }}
              />
            </div>
            <button
              type="button"
              className="btn btn-danger"
              style={{ width: '100%', fontSize: 11, padding: '5px 8px' }}
              onClick={onCancelJob}
            >
              <XCircle size={12} /> Cancel Build
            </button>
          </div>
        )}

        {modelError && (
          <div className="error-banner">
            <div>{modelError}</div>
            {modelJob?.status === 'failed' && (
              <button
                type="button"
                className="btn"
                style={{ marginTop: 7, width: '100%', fontSize: 11 }}
                onClick={onRetryJob}
              >
                <RotateCcw size={12} /> Retry Generation
              </button>
            )}
          </div>
        )}
      </div>

      {/* 03. Saved Sites */}
      <div className="panel-section" style={{ borderBottom: 'none', flex: 1, overflowY: 'auto' }}>
        <h2 className="panel-title">
          <span>
            <span className="step-index">03</span>Saved Sites
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>{aois.length}</span>
        </h2>

        {aois.length === 0 ? (
          <div className="mono-meta">No saved footprints yet.</div>
        ) : (
          aois.map((aoi) => (
            <div
              key={aoi.id}
              className={`saved-list-item ${selectedAoi?.id === aoi.id ? 'selected' : ''}`}
              onClick={() => onSelectAoi(aoi)}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontWeight: 600,
                    fontSize: 12.5,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <MapPin size={12} color={selectedAoi?.id === aoi.id ? '#e85d2a' : '#6e6c65'} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {aoi.name}
                  </span>
                </div>
                <div className="mono-meta" style={{ marginTop: 3 }}>
                  {Math.round(aoi.area_sqm)} m² &middot; {aoi.centroid_lat.toFixed(4)}, {aoi.centroid_lon.toFixed(4)}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-danger"
                style={{ padding: '5px 7px', flexShrink: 0 }}
                title="Delete area"
                aria-label={`Delete ${aoi.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteAoi(aoi.id);
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
