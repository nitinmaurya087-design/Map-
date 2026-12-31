import { Box, Compass, Map as MapIcon, SlidersHorizontal } from 'lucide-react';

export type AppView = 'map' | 'twin3d' | 'admin';

interface TopBarProps {
  activeView: AppView;
  onViewChange: (view: AppView) => void;
  hasModel: boolean;
  isModeling?: boolean;
  backendConnected?: boolean;
}

export function TopBar({ activeView, onViewChange, hasModel, isModeling, backendConnected }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <Compass size={16} strokeWidth={2.2} />
        </div>
        <div className="brand-text">
          <h1>
            GeoTwin <em>3D</em>
          </h1>
          <span className="brand-sub">Survey &amp; Massing Studio</span>
        </div>
      </div>

      <nav className="view-tabs" aria-label="Primary Views">
        <button
          type="button"
          className={`view-tab ${activeView === 'map' ? 'active' : ''}`}
          onClick={() => onViewChange('map')}
        >
          <MapIcon size={14} strokeWidth={1.8} />
          <span>Site Map</span>
        </button>
        <button
          type="button"
          className={`view-tab ${activeView === 'twin3d' ? 'active' : ''}`}
          onClick={() => onViewChange('twin3d')}
          disabled={!hasModel}
          title={hasModel ? 'View interactive 3D visual model' : 'Select a building or boundary first'}
        >
          <Box size={14} strokeWidth={1.8} />
          <span>3D Model</span>
        </button>
        <button
          type="button"
          className={`view-tab ${activeView === 'admin' ? 'active' : ''}`}
          onClick={() => onViewChange('admin')}
        >
          <SlidersHorizontal size={14} strokeWidth={1.8} />
          <span>Pipeline</span>
        </button>
      </nav>

      <div className="status-pills">
        <span className={`status-chip ${isModeling ? 'busy' : 'ready'}`}>
          <span className="status-dot" />
          {isModeling
            ? 'Building Model'
            : backendConnected
              ? 'Backend Live'
              : hasModel
                ? 'Model Ready'
                : 'Browser Studio'}
        </span>
      </div>
    </header>
  );
}
