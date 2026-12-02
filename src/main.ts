import './style.css';
import { AssetLoader } from './core/AssetLoader';
import { Engine } from './core/Engine';
import { QualityManager } from './core/QualityManager';
import { SceneManager } from './core/SceneManager';
import { SolarOverviewScene } from './scenes/SolarOverviewScene';
import { HudController } from './ui/HudController';
import { InfoCard } from './ui/InfoCard';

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
    onOverview: () => {
      const active = sceneManager.getActiveScene();
      if (active instanceof SolarOverviewScene) {
        active.resetOverview();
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

  await sceneManager.switchTo('overview');
  engine.start();

  requestAnimationFrame(() => {
    loadingScreen.classList.add('fade-out');
  });
}

void bootstrap();
