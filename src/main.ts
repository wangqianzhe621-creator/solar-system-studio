import './style.css';
import { AssetLoader } from './core/AssetLoader';
import { Engine } from './core/Engine';
import { QualityManager } from './core/QualityManager';
import { SceneManager } from './core/SceneManager';
import type { DiveBodyId } from './data/atmosphereData';
import { GasGiantDiveScene } from './scenes/GasGiantDiveScene';
import { InteriorCutawayScene } from './scenes/InteriorCutawayScene';
import { BlackHoleScene } from './scenes/BlackHoleScene';
import { EuropaOceanScene, type EuropaStage } from './scenes/EuropaOceanScene';
import { MarsSurfaceScene } from './scenes/MarsSurfaceScene';
import { SkySwapScene } from './scenes/SkySwapScene';
import { SolarOverviewScene } from './scenes/SolarOverviewScene';
import { BlackHolePanel } from './ui/BlackHolePanel';
import { EuropaPanel } from './ui/EuropaPanel';
import { HudController } from './ui/HudController';
import { InfoCard } from './ui/InfoCard';
import { SkySwapPanel } from './ui/SkySwapPanel';
import {
  DiveTelemetryController,
  MarsTelemetryController,
  TelemetryPanel,
} from './ui/TelemetryPanel';

async function bootstrap(): Promise<void> {
  const container = document.getElementById('canvas-container')!;
  const labelsLayer = document.getElementById('labels-layer')!;
  const fadeOverlay = document.getElementById('scene-fade-overlay')!;
  const loadingScreen = document.getElementById('loading-screen')!;
  const progressBar = document.getElementById('loading-progress-bar')!;
  const progressPercent = document.getElementById('loading-percent')!;
  const loadingDetail = document.getElementById('loading-detail')!;
  const loadingSource = document.getElementById('loading-asset-source')!;

  const qualityManager = new QualityManager('balanced');
  const assetLoader = new AssetLoader();

  let sceneManager!: SceneManager;
  let hud!: HudController;
  let telemetryPanel!: TelemetryPanel;
  let divePanel!: DiveTelemetryController;
  let marsPanel!: MarsTelemetryController;
  let skySwapPanel!: SkySwapPanel;
  let blackHolePanel!: BlackHolePanel;
  let europaPanel!: EuropaPanel;

  const engine = new Engine(container, qualityManager, {
    onFrame: (dt, elapsed) => {
      sceneManager.update(dt, elapsed);
    },
    onResize: (width, height) => {
      sceneManager.resize(width, height);
    },
    onStats: (stats) => {
      hud?.updateStats(stats);
    },
    onContextNotice: (notice) => {
      if (notice.visible) {
        hud?.showRenderNotice(notice.title ?? '渲染提示', notice.message ?? '');
      } else {
        hud?.hideRenderNotice();
      }
    },
  });

  const infoCard = new InfoCard({
    onClose: () => {
      hud.setHasSelectedBody(false);
    },
    onOverview: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.resetOverview();
      }
    },
    onEnterInterior: (bodyId) => {
      void enterInteriorScene(bodyId);
    },
    onEnterDive: (bodyId) => {
      void enterDiveScene(bodyId === 'saturn' ? 'saturn' : 'jupiter');
    },
    onEnterLanding: () => {
      void enterMarsScene();
    },
    onTriggerSolarStorm: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.triggerSolarStorm();
      }
    },
    onEnterEuropa: () => {
      void enterEuropaScene();
    },
  });

  const enterOverviewScene = async (bodyId?: string): Promise<void> => {
    telemetryPanel.setVisible(false);
    divePanel.setVisible(false);
    marsPanel.setVisible(false);
    skySwapPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('overview');
    await sceneManager.switchTo('overview', bodyId ? { bodyId } : undefined);
  };

  const enterInteriorScene = async (bodyId: string): Promise<void> => {
    infoCard.hide();
    divePanel.setVisible(false);
    marsPanel.setVisible(false);
    skySwapPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('interior');
    telemetryPanel.setVisible(true);
    await sceneManager.switchTo('interior', { bodyId });
  };

  const enterDiveScene = async (bodyId: DiveBodyId): Promise<void> => {
    infoCard.hide();
    telemetryPanel.setVisible(false);
    marsPanel.setVisible(false);
    skySwapPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('dive');
    divePanel.setVisible(true);
    await sceneManager.switchTo('dive', { bodyId });
  };

  const enterMarsScene = async (): Promise<void> => {
    infoCard.hide();
    telemetryPanel.setVisible(false);
    divePanel.setVisible(false);
    skySwapPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('mars');
    marsPanel.setVisible(true);
    await sceneManager.switchTo('mars', { bodyId: 'mars' });
  };

  const enterSkySwapScene = async (): Promise<void> => {
    if (sceneManager.getCurrentSceneId() === 'skyswap') {
      void enterOverviewScene();
      return;
    }
    infoCard.hide();
    telemetryPanel.setVisible(false);
    divePanel.setVisible(false);
    marsPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('skyswap');
    skySwapPanel.setVisible(true);
    await sceneManager.switchTo('skyswap');
  };

  const enterBlackHoleScene = async (): Promise<void> => {
    if (sceneManager.getCurrentSceneId() === 'blackhole') {
      void enterOverviewScene();
      return;
    }
    infoCard.hide();
    telemetryPanel.setVisible(false);
    divePanel.setVisible(false);
    marsPanel.setVisible(false);
    skySwapPanel.setVisible(false);
    europaPanel.setVisible(false);
    hud.setSceneMode('blackhole');
    blackHolePanel.setVisible(true);
    await sceneManager.switchTo('blackhole');
  };

  const enterEuropaScene = async (stage: EuropaStage = 'surface'): Promise<void> => {
    if (sceneManager.getCurrentSceneId() === 'europa') {
      void enterOverviewScene('europa');
      return;
    }
    infoCard.hide();
    telemetryPanel.setVisible(false);
    divePanel.setVisible(false);
    marsPanel.setVisible(false);
    skySwapPanel.setVisible(false);
    blackHolePanel.setVisible(false);
    hud.setSceneMode('europa');
    europaPanel.setVisible(true);
    await sceneManager.switchTo('europa', { bodyId: 'europa', europaStage: stage });
  };

  telemetryPanel = new TelemetryPanel({
    onCutAngleChange: (deg) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene) {
        active.setCutAngleDeg(deg);
      }
    },
    onExplodeChange: (percent) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene) {
        active.setExplodePercent(percent);
      }
    },
    onLayerSelect: (layerId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene) {
        active.selectLayerById(layerId);
      }
    },
    onLayerHover: (layerId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene) {
        active.setExternalHover(layerId);
      }
    },
    onSwitchBody: (bodyId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene && active.getBodyId() === bodyId) {
        return;
      }
      void enterInteriorScene(bodyId);
    },
    onReturnOrbit: () => {
      const active = sceneManager.getActiveScene();
      const bodyId = active instanceof InteriorCutawayScene ? active.getBodyId() : undefined;
      void enterOverviewScene(bodyId);
    },
  });

  divePanel = new DiveTelemetryController({
    onModeChange: (mode) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof GasGiantDiveScene) {
        active.setDiveMode(mode);
      }
    },
    onDepthScrub: (depthKm) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof GasGiantDiveScene) {
        active.setTargetDepthKm(depthKm);
      }
    },
    onSwitchBody: (bodyId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof GasGiantDiveScene && active.getBodyId() === bodyId) {
        return;
      }
      void enterDiveScene(bodyId);
    },
    onEmergencyAscend: () => {
      const active = sceneManager.getActiveScene();
      const bodyId = active instanceof GasGiantDiveScene ? active.getBodyId() : undefined;
      void enterOverviewScene(bodyId);
    },
  });

  marsPanel = new MarsTelemetryController({
    onCameraModeChange: (mode) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof MarsSurfaceScene) {
        active.setCameraMode(mode);
      }
    },
    onTimeChange: (hours) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof MarsSurfaceScene) {
        active.setMarsTimeHours(hours);
      }
    },
    onBlueSunsetPreset: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof MarsSurfaceScene) {
        active.triggerBlueSunsetPreset();
      }
    },
    onSelectSite: (siteId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof MarsSurfaceScene) {
        active.focusScienceSite(siteId);
      }
    },
    onLaunchOrbit: () => {
      void enterOverviewScene('mars');
    },
  });

  skySwapPanel = new SkySwapPanel({
    onSelectBody: (bodyId) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SkySwapScene) {
        active.setBody(bodyId);
      }
    },
    onPhaseChange: (deg) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SkySwapScene) {
        active.setPhaseAngleDeg(deg);
      }
    },
    onElevationChange: (deg) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SkySwapScene) {
        active.setElevationDeg(deg);
      }
    },
    onPreset: (preset) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SkySwapScene) {
        active.applyViewPreset(preset);
      }
    },
    onReturnOverview: () => {
      void enterOverviewScene();
    },
  });

  europaPanel = new EuropaPanel({
    onSelectStage: (stage) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setStage(stage);
      }
    },
    onStartDrill: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.startDrill();
      }
    },
    onReplayDrill: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setStage('drill');
      }
    },
    onToggleFlashlight: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.toggleFlashlight();
      }
    },
    onTriggerSonar: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.triggerSonar();
      }
    },
    onToggleMute: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.toggleAudioMute();
      }
    },
    onReturnOverview: () => {
      void enterOverviewScene('europa');
    },
    onVirtualInput: (action, activeFlag) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setVirtualInput(action, activeFlag);
      }
    },
  });

  blackHolePanel = new BlackHolePanel({
    onSpinChange: (spin) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.setSpin(spin);
      }
    },
    onDensityChange: (density) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.setDiskDensity(density);
      }
    },
    onToggleJets: (show) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.setShowJets(show);
      }
    },
    onViewModeChange: (mode) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.setViewMode(mode);
      }
    },
    onPlunge: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.startHorizonPlunge();
      }
    },
    onOrbitReset: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof BlackHoleScene) {
        active.resetOrbit();
      }
    },
    onReturnOverview: () => {
      void enterOverviewScene();
    },
  });

  europaPanel = new EuropaPanel({
    onSelectStage: (stage) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setStage(stage);
      }
    },
    onStartDrill: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.startDrill();
      }
    },
    onReplayDrill: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setStage('drill');
      }
    },
    onToggleFlashlight: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.toggleFlashlight();
      }
    },
    onTriggerSonar: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.triggerSonar();
      }
    },
    onToggleMute: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.toggleAudioMute();
      }
    },
    onReturnOverview: () => {
      void enterOverviewScene('europa');
    },
    onVirtualInput: (action, activeFlag) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof EuropaOceanScene) {
        active.setVirtualInput(action, activeFlag);
      }
    },
  });

  hud = new HudController(qualityManager, {
    onSelectBody: (id) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.selectBody(id);
      }
    },
    onResetOverview: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.resetOverview();
      }
    },
    onTriggerSolarStorm: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.triggerSolarStorm();
      }
    },
    onEnterSkySwap: () => {
      void enterSkySwapScene();
    },
    onEnterBlackHole: () => {
      void enterBlackHoleScene();
    },
    onEnterEuropa: () => {
      void enterEuropaScene();
    },
    onTriggerCatastrophe: (preset) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.triggerBlackHoleCatastrophe(preset);
      }
    },
    onCatastropheSpeedChange: (scale) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.setCatastropheTimeScale(scale);
      }
    },
    onCatastropheCameraToggle: (mode) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.setCatastropheCameraMode(mode);
      }
    },
    onResetCatastrophe: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.resetBlackHoleCatastrophe();
      }
    },
    onEscape: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof InteriorCutawayScene) {
        void enterOverviewScene(active.getBodyId());
      } else if (active instanceof GasGiantDiveScene) {
        void enterOverviewScene(active.getBodyId());
      } else if (active instanceof MarsSurfaceScene) {
        void enterOverviewScene('mars');
      } else if (active instanceof SkySwapScene || active instanceof BlackHoleScene) {
        void enterOverviewScene();
      } else if (active instanceof EuropaOceanScene) {
        void enterOverviewScene('europa');
      } else if (active instanceof SolarOverviewScene) {
        active.resetOverview();
      }
    },
    onSettingsChange: (settings) => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.setPlaying(settings.isPlaying);
        active.setSpeedMultiplier(settings.speedMultiplier);
        active.setShowOrbits(settings.showOrbits);
        active.setShowLabels(settings.showLabels);
        active.setShowAsteroids(settings.showAsteroids);
      }
    },
  });

  sceneManager = new SceneManager(engine, assetLoader, qualityManager, fadeOverlay);

  sceneManager.register('overview', () => {
    return new SolarOverviewScene(labelsLayer, {
      getSettings: () => hud.getSettingsSnapshot(),
      onSelectBody: (body) => {
        infoCard.show(body);
        hud.setSelectedNavBody(body?.id ?? null);
        hud.setHasSelectedBody(Boolean(body));
      },
      onSolarStormStateChange: (active, phaseText) => {
        hud.setSolarStormState(active, phaseText);
      },
      onCatastropheUpdate: (snapshot) => {
        hud.updateCatastropheState(snapshot);
      },
      onEuropaProximityChange: (near) => {
        hud.setEuropaProximity(near);
      },
    });
  });

  sceneManager.register('interior', () => {
    return new InteriorCutawayScene({
      onSpecLoaded: (spec, initialLayer) => {
        telemetryPanel.loadSpec(spec, initialLayer);
      },
      onLayerHover: (layer) => {
        telemetryPanel.setHoveredLayer(layer);
      },
      onLayerSelect: (layer) => {
        telemetryPanel.setSelectedLayer(layer);
      },
      onCutAngleSync: (deg) => {
        telemetryPanel.syncCutAngleFromScene(deg);
      },
    });
  });

  sceneManager.register('dive', () => {
    return new GasGiantDiveScene({
      onTelemetry: (sample, mode, lightningActive) => {
        divePanel.update(sample, mode, lightningActive);
      },
    });
  });

  sceneManager.register('mars', () => {
    return new MarsSurfaceScene({
      onTelemetry: (snapshot) => {
        marsPanel.update(snapshot);
      },
      onSiteActivated: (site) => {
        marsPanel.showSite(site);
      },
    });
  });

  sceneManager.register('skyswap', () => {
    return new SkySwapScene({
      onTelemetry: (snapshot) => {
        skySwapPanel.update(snapshot);
      },
    });
  });

  sceneManager.register('blackhole', () => {
    return new BlackHoleScene({
      onTelemetry: (snapshot) => {
        blackHolePanel.update(snapshot);
      },
    });
  });

  sceneManager.register('europa', () => {
    return new EuropaOceanScene({
      onTelemetry: (snapshot) => {
        europaPanel.update(snapshot);
      },
    });
  });

  const maxAniso = Math.min(
    engine.getHardwareMaxAnisotropy(),
    qualityManager.getConfig().anisotropy,
  );

  const summary = await assetLoader.preloadOverviewTextures(maxAniso, (info) => {
    progressBar.style.width = `${info.percent}%`;
    progressPercent.textContent = `${info.percent}%`;
    loadingDetail.textContent = `加载 ${info.label} (${info.loaded}/${info.total})`;
    loadingSource.textContent =
      info.source === 'disk'
        ? '2K/4K 卫星实测贴图'
        : info.source === 'procedural'
          ? '程序化高清纹理兜底'
          : '可选贴图已跳过';
  });

  loadingDetail.textContent = `资源就绪（实测贴图 ${summary.loadedFromDisk} 张 · 程序兜底 ${summary.generatedProcedurally} 张）`;

  hud.setSceneMode('overview');
  await sceneManager.switchTo('overview');
  engine.start();

  requestAnimationFrame(() => {
    loadingScreen.classList.add('fade-out');
  });
}

void bootstrap();
