import * as THREE from 'three';
import { fbm3D, ridged3D } from '../core/ProceduralTextures';

export interface MarsScienceSite {
  id: string;
  nameCn: string;
  nameEn: string;
  category: string;
  coordsLabel: string;
  x: number;
  z: number;
  minerals: string[];
  color: string;
  description: string;
}

interface MarsCrater {
  x: number;
  z: number;
  radius: number;
  depth: number;
}

export const MARS_SUNSET_PASS_DIR = { x: -0.9765, z: -0.2155 } as const;

const MARS_CRATERS: readonly MarsCrater[] = [
  { x: -24, z: -22, radius: 14, depth: 3.4 },
  { x: 34, z: -30, radius: 18, depth: 4.2 },
  { x: -38, z: 20, radius: 12, depth: 2.7 },
  { x: 42, z: 32, radius: 16, depth: 3.6 },
];

export const MARS_SCIENCE_SITES: readonly MarsScienceSite[] = [
  {
    id: 'hematite-outcrop',
    nameCn: '赤铁矿沉积岩露头',
    nameEn: 'HEMATITE RIDGE OUTCROP',
    category: '矿物地质采样',
    coordsLabel: '18.38°N, 77.58°E',
    x: 16,
    z: -15,
    minerals: ['结晶赤铁矿 (Fe₂O₃)', '硫酸镁盐', '黏土矿物'],
    color: '#fb923c',
    description:
      '裸露的层状沉积岩壁中富含只有在液态水长期浸泡或热液环境中才能结晶的灰黑色赤铁矿结核（俗称“火星蓝莓”），是火星远古湿润环境的直接矿物学证据。',
  },
  {
    id: 'ancient-delta',
    nameCn: '古老河床与三角洲遗迹',
    nameEn: 'ANCIENT JEZERO DELTA',
    category: '古水文探测点',
    coordsLabel: '18.42°N, 77.49°E',
    x: -21,
    z: -19,
    minerals: ['蒙脱石黏土', '碳酸盐沉积', '磨圆砾石'],
    color: '#38bdf8',
    description:
      '大约 35 亿年前，一条奔腾的远古河流汇入耶泽罗撞击坑湖泊并在此冲积出扇形三角洲；细粒泥岩与碳酸盐层极有希望封存远古微生物的有机分子印记。',
  },
  {
    id: 'olympus-vista',
    nameCn: '奥林帕斯山远景观测点',
    nameEn: 'OLYMPUS MONS VISTA',
    category: '火山地形地标',
    coordsLabel: '18.65°N, 77.72°E',
    x: 29,
    z: 22,
    minerals: ['玄武岩熔岩', '斜长石', '橄榄石斑晶'],
    color: '#facc15',
    description:
      '向东北方眺望可见巨大的盾状火山远景轮廓。由于火星缺乏地球般的板块漂移，地幔热柱在数亿年间持续于同一位置喷发，堆叠出高达 21.9 公里的太阳系第一高峰。',
  },
  {
    id: 'basalt-ridge',
    nameCn: '风蚀玄武岩熔岩脊',
    nameEn: 'AEOLIAN BASALT RIDGE',
    category: '风成地貌观测',
    coordsLabel: '18.31°N, 77.45°E',
    x: -23,
    z: 24,
    minerals: ['富铁玄武岩', '辉石', '氧化铁风化尘'],
    color: '#f472b6',
    description:
      '历经数十亿年火星沙尘暴的磨蚀，暗色玄武岩熔岩流被雕刻出锐利的“雅丹”风棱脊与新月形波纹沙丘，表面微弱氧化铁尘埃层随火星风向缓慢迁移。',
  },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic analytical Mars terrain heightfield (Jezero-inspired basin + craters + western V-canyon pass + distant Olympus ridge).
 */
export function getMarsTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);

  // Macro rolling terrain + rocky ridges + wind-carved asymmetric dunes
  const macro = (fbm3D(x * 0.018 + 2.3, 1.4, z * 0.018 - 1.7, 4) - 0.5) * 9.5;
  const ridge = (ridged3D(x * 0.032 - 4.1, 0.7, z * 0.032 + 3.2, 3) - 0.35) * 6.4;
  const rippleWarp = fbm3D(x * 0.06, 2.1, z * 0.06, 2) * 3.0;
  const dunePhase = x * 0.34 + z * 0.17 + rippleWarp;
  const dunes = (Math.sin(dunePhase) + 0.34 * Math.sin(dunePhase * 2.0 + 0.7)) * 0.22;

  let h = macro + ridge + dunes;

  // Impact craters with bowl + raised rim
  for (const c of MARS_CRATERS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.radius * 1.42) {
      const nd = d / c.radius;
      if (nd < 0.85) {
        const bowl = 1 - (nd / 0.85) * (nd / 0.85);
        h -= bowl * c.depth;
      } else {
        const rimT = (nd - 0.85) / 0.57;
        const rim = Math.sin(rimT * Math.PI);
        h += rim * c.depth * 0.34;
      }
    }
  }

  // Keep landing basin near (0, 0) gentle for stable touchdown
  const landingFlatten = smoothstep(5.5, 16.5, r);
  h *= 0.22 + 0.78 * landingFlatten;

  // Sculpted Western Blue Sunset Canyon Pass + terraced canyon walls & Olympus shield silhouette
  const along = x * MARS_SUNSET_PASS_DIR.x + z * MARS_SUNSET_PASS_DIR.z;
  const across = Math.abs(-x * MARS_SUNSET_PASS_DIR.z + z * MARS_SUNSET_PASS_DIR.x);
  const mesaNoise = ridged3D(x * 0.022 + 5.1, 3.3, z * 0.022 - 2.4, 3);
  const angRatio = along > 18 ? across / Math.max(18, along) : 99;

  if (r > 56) {
    const rimFactor = smoothstep(56, 148, r);
    const rawMesa = 12.0 + mesaNoise * 22.0;
    const terracedMesa = rawMesa + Math.sin(rawMesa * 0.95) * 0.55;

    let notchSuppression = 1.0;
    if (along > 18 && angRatio < 0.32) {
      notchSuppression = 1.0 - (1.0 - smoothstep(0.08, 0.25, angRatio)) * 0.92;
    }
    h += rimFactor * terracedMesa * notchSuppression;

    // Towering Olympus Mons shield silhouette in the northeast (+X, +Z)
    const olympusDir = Math.max(0, (x * 0.72 + z * 0.69) / Math.max(1, r));
    if (olympusDir > 0.65 && r > 96) {
      const shield = Math.pow((olympusDir - 0.65) / 0.35, 1.8) * smoothstep(96, 156, r);
      h += shield * 28.0;
    }
  }

  // Flanking NW & SW stepped canyon walls + mid-ground layered spurs around the sunset V-pass
  if (along > 18 && angRatio >= 0.16 && angRatio < 0.72) {
    const wallBump =
      Math.exp(-Math.pow((angRatio - 0.36) / 0.16, 2)) *
      smoothstep(48, 132, r) *
      (15.0 + mesaNoise * 13.0);
    const terracedWall = wallBump + Math.sin(wallBump * 0.9) * 0.5;
    h += terracedWall;

    if (r >= 50 && r <= 104 && angRatio > 0.24 && angRatio < 0.55) {
      const spurMask = smoothstep(50, 68, r) * (1 - smoothstep(84, 104, r));
      const angMask = smoothstep(0.24, 0.34, angRatio) * (1 - smoothstep(0.45, 0.55, angRatio));
      h += spurMask * angMask * (4.0 + mesaNoise * 4.5);
    }
  }

  return h;
}

export function getMarsTerrainNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const eps = 0.4;
  const hL = getMarsTerrainHeight(x - eps, z);
  const hR = getMarsTerrainHeight(x + eps, z);
  const hD = getMarsTerrainHeight(x, z - eps);
  const hU = getMarsTerrainHeight(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}
