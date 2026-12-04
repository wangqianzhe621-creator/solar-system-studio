import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AVAILABLE_MODELS, AVAILABLE_TEXTURES } from 'virtual:available-assets';
import {
  createProceduralCraterTexture,
  createProceduralEarthCloudsTexture,
  createProceduralEarthDayTexture,
  createProceduralEarthNightTexture,
  createProceduralEarthNormalTexture,
  createProceduralEarthSpecularTexture,
  createProceduralEuropaTexture,
  createProceduralIceGiantTexture,
  createProceduralJupiterTexture,
  createProceduralMarsTexture,
  createProceduralMilkyWayTexture,
  createProceduralSaturnRingTexture,
  createProceduralSaturnTexture,
  createProceduralSunTexture,
  createProceduralVenusTexture,
} from './ProceduralTextures';

export type TextureSlotKey =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earthDay'
  | 'earthNight'
  | 'earthClouds'
  | 'earthNormal'
  | 'earthSpecular'
  | 'moon'
  | 'mars'
  | 'marsNormal'
  | 'jupiter'
  | 'europa'
  | 'saturn'
  | 'saturnRing'
  | 'uranus'
  | 'neptune'
  | 'milkyWay';

interface TextureSlotSpec {
  candidates: readonly string[];
  colorSpace: THREE.ColorSpace;
  label: string;
  optional?: boolean;
  wrapS?: THREE.Wrapping;
  wrapT?: THREE.Wrapping;
  fallback?: (anisotropy: number) => THREE.Texture;
}

const TEXTURE_SPECS: Record<TextureSlotKey, TextureSlotSpec> = {
  sun: {
    candidates: ['sun_4k.jpg', 'sun_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '太阳光球贴图',
    fallback: createProceduralSunTexture,
  },
  mercury: {
    candidates: ['mercury_4k.jpg', 'mercury_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '水星表面贴图',
    fallback: (a) => createProceduralCraterTexture(false, a),
  },
  venus: {
    candidates: ['venus_atmosphere_4k.jpg', 'venus_atmosphere_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '金星大气贴图',
    fallback: createProceduralVenusTexture,
  },
  earthDay: {
    candidates: ['earth_day_4k.jpg', 'earth_day_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '地球日间贴图',
    fallback: createProceduralEarthDayTexture,
  },
  earthNight: {
    candidates: ['earth_night_4k.jpg', 'earth_night_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '地球夜景灯光贴图',
    fallback: createProceduralEarthNightTexture,
  },
  earthClouds: {
    candidates: ['earth_clouds_4k.jpg', 'earth_clouds_2k.jpg'],
    colorSpace: THREE.NoColorSpace,
    label: '地球气旋云层贴图',
    fallback: createProceduralEarthCloudsTexture,
  },
  earthNormal: {
    candidates: ['earth_normal_4k.jpg', 'earth_normal_2k.jpg'],
    colorSpace: THREE.NoColorSpace,
    label: '地球地形法线贴图',
    fallback: createProceduralEarthNormalTexture,
  },
  earthSpecular: {
    candidates: ['earth_specular_4k.jpg', 'earth_specular_2k.jpg'],
    colorSpace: THREE.NoColorSpace,
    label: '地球海洋高光贴图',
    fallback: createProceduralEarthSpecularTexture,
  },
  moon: {
    candidates: ['moon_4k.jpg', 'moon_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '月球表面贴图',
    fallback: (a) => createProceduralCraterTexture(true, a),
  },
  mars: {
    candidates: ['mars_4k.jpg', 'mars_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '火星表面贴图',
    fallback: createProceduralMarsTexture,
  },
  marsNormal: {
    candidates: ['mars_normal_4k.jpg', 'mars_normal_2k.jpg'],
    colorSpace: THREE.NoColorSpace,
    label: '火星法线贴图',
    optional: true,
  },
  jupiter: {
    candidates: ['jupiter_4k.jpg', 'jupiter_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '木星大气贴图',
    fallback: createProceduralJupiterTexture,
  },
  europa: {
    candidates: ['europa_4k.jpg', 'europa_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '木卫二冰壳贴图',
    fallback: createProceduralEuropaTexture,
  },
  saturn: {
    candidates: ['saturn_4k.jpg', 'saturn_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '土星大气贴图',
    fallback: createProceduralSaturnTexture,
  },
  saturnRing: {
    candidates: ['saturn_ring_alpha.png'],
    colorSpace: THREE.SRGBColorSpace,
    label: '土星光环贴图',
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    fallback: createProceduralSaturnRingTexture,
  },
  uranus: {
    candidates: ['uranus_4k.jpg', 'uranus_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '天王星表面贴图',
    fallback: (a) => createProceduralIceGiantTexture(false, a),
  },
  neptune: {
    candidates: ['neptune_4k.jpg', 'neptune_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '海王星表面贴图',
    fallback: (a) => createProceduralIceGiantTexture(true, a),
  },
  milkyWay: {
    candidates: ['stars_milky_way_4k.jpg', 'stars_milky_way_2k.jpg'],
    colorSpace: THREE.SRGBColorSpace,
    label: '银河深空背景贴图',
    fallback: createProceduralMilkyWayTexture,
  },
};

export interface LoadProgressInfo {
  loaded: number;
  total: number;
  percent: number;
  label: string;
  source: 'disk' | 'procedural' | 'skipped';
}

export interface PreloadSummary {
  loadedFromDisk: number;
  generatedProcedurally: number;
  skippedOptional: number;
}

export class AssetLoader {
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly gltfLoader = new GLTFLoader();
  private readonly availableTextures = new Set<string>(AVAILABLE_TEXTURES);
  private readonly availableModels = new Set<string>(AVAILABLE_MODELS);

  private readonly textureCache = new Map<TextureSlotKey, THREE.Texture>();
  private readonly diskLoadedSlots = new Set<TextureSlotKey>();

  private findCandidateFile(candidates: readonly string[]): string | null {
    for (const file of candidates) {
      if (this.availableTextures.has(file)) {
        return file;
      }
    }
    return null;
  }

  private configureTexture(
    tex: THREE.Texture,
    spec: TextureSlotSpec,
    anisotropy: number,
  ): THREE.Texture {
    tex.colorSpace = spec.colorSpace;
    tex.wrapS = spec.wrapS ?? THREE.RepeatWrapping;
    tex.wrapT = spec.wrapT ?? THREE.ClampToEdgeWrapping;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  private loadImageTexture(url: string): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => resolve(tex),
        undefined,
        (err) => reject(err),
      );
    });
  }

  async preloadOverviewTextures(
    maxAnisotropy: number,
    onProgress?: (info: LoadProgressInfo) => void,
  ): Promise<PreloadSummary> {
    const slots = Object.keys(TEXTURE_SPECS) as TextureSlotKey[];
    const total = slots.length;
    let completed = 0;
    let loadedFromDisk = 0;
    let generatedProcedurally = 0;
    let skippedOptional = 0;

    for (const slot of slots) {
      const spec = TEXTURE_SPECS[slot];

      if (this.textureCache.has(slot)) {
        completed += 1;
        onProgress?.({
          loaded: completed,
          total,
          percent: Math.round((completed / total) * 100),
          label: spec.label,
          source: this.diskLoadedSlots.has(slot) ? 'disk' : 'procedural',
        });
        continue;
      }

      const file = this.findCandidateFile(spec.candidates);
      let source: 'disk' | 'procedural' | 'skipped' = 'skipped';

      if (file) {
        try {
          const base = import.meta.env.BASE_URL;
          const tex = await this.loadImageTexture(`${base}textures/${file}`);
          this.configureTexture(tex, spec, maxAnisotropy);
          this.textureCache.set(slot, tex);
          this.diskLoadedSlots.add(slot);
          loadedFromDisk += 1;
          source = 'disk';
        } catch {
          if (spec.fallback) {
            const tex = spec.fallback(maxAnisotropy);
            this.configureTexture(tex, spec, maxAnisotropy);
            this.textureCache.set(slot, tex);
            generatedProcedurally += 1;
            source = 'procedural';
          } else {
            skippedOptional += 1;
          }
        }
      } else if (spec.fallback) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const tex = spec.fallback(maxAnisotropy);
        this.configureTexture(tex, spec, maxAnisotropy);
        this.textureCache.set(slot, tex);
        generatedProcedurally += 1;
        source = 'procedural';
      } else {
        skippedOptional += 1;
      }

      completed += 1;
      onProgress?.({
        loaded: completed,
        total,
        percent: Math.round((completed / total) * 100),
        label: spec.label,
        source,
      });
    }

    return { loadedFromDisk, generatedProcedurally, skippedOptional };
  }

  getTexture(slot: TextureSlotKey): THREE.Texture | undefined {
    return this.textureCache.get(slot);
  }

  hasDiskTexture(slot: TextureSlotKey): boolean {
    return this.diskLoadedSlots.has(slot);
  }

  updateAnisotropy(anisotropy: number): void {
    this.textureCache.forEach((tex) => {
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
    });
  }

  getCachedTextures(): Set<THREE.Texture> {
    return new Set(this.textureCache.values());
  }

  hasModel(filename: string): boolean {
    return this.availableModels.has(filename);
  }

  async loadGLTFModel(filename: string): Promise<GLTF> {
    if (!this.hasModel(filename)) {
      throw new Error(`Model "${filename}" is not present in public/models/`);
    }
    return this.gltfLoader.loadAsync(`${import.meta.env.BASE_URL}models/${filename}`);
  }

  disposeAll(): void {
    this.textureCache.forEach((tex) => tex.dispose());
    this.textureCache.clear();
    this.diskLoadedSlots.clear();
  }
}
