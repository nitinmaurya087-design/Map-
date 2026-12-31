import { Compass, Layers, Mountain } from 'lucide-react';
import type { MapLayerState } from '../types/geospatial';

interface LayerControlPanelProps {
  layers: MapLayerState;
  onChange: (next: MapLayerState) => void;
  onResetNorth: () => void;
  onTilt3D: () => void;
  onTopDown: () => void;
}

export function LayerControlPanel({
  layers,
  onChange,
  onResetNorth,
  onTilt3D,
  onTopDown,
}: LayerControlPanelProps) {
  return (
    <div className="floating-layer-card">
      <div className="panel-title" style={{ marginBottom: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Layers size={11} /> Base Layer
        </span>
      </div>

      <div className="segmented" style={{ marginBottom: 10 }}>
        {(['hybrid', 'streets', 'satellite'] as const).map((bm) => (
          <button
            key={bm}
            type="button"
            className={`segmented-btn ${layers.basemap === bm ? 'active' : ''}`}
            onClick={() => onChange({ ...layers, basemap: bm })}
            title={
              bm === 'hybrid'
                ? 'High-res satellite imagery with latest place & road labels'
                : bm === 'streets'
                  ? 'Live OpenStreetMap global street & building map'
                  : 'Pure aerial/satellite imagery'
            }
          >
            {bm === 'hybrid' ? 'Hybrid' : bm === 'streets' ? 'Streets' : 'Aerial'}
          </button>
        ))}
      </div>

      <div className="field-row" style={{ marginBottom: 9, gap: 6 }}>
        <button
          type="button"
          className="btn"
          style={{ flex: 1, fontSize: 11, padding: '5px 6px' }}
          onClick={onTilt3D}
        >
          3D Tilt
        </button>
        <button
          type="button"
          className="btn"
          style={{ flex: 1, fontSize: 11, padding: '5px 6px' }}
          onClick={onTopDown}
        >
          Plan 2D
        </button>
        <button
          type="button"
          className="btn"
          style={{ padding: '5px 8px' }}
          onClick={onResetNorth}
          title="Reset North Bearing"
          aria-label="Reset North Bearing"
        >
          <Compass size={13} />
        </button>
      </div>

      <label
        className="checkbox-row"
        style={{
          marginBottom: 0,
          paddingTop: 8,
          borderTop: '1px solid var(--border-subtle)',
          fontSize: 11.5,
        }}
      >
        <input
          type="checkbox"
          checked={layers.terrain3d}
          onChange={(e) => onChange({ ...layers, terrain3d: e.target.checked })}
        />
        <Mountain size={12} />
        <span>3D Terrain Relief</span>
      </label>
    </div>
  );
}
