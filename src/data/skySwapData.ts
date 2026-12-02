import type { TextureSlotKey } from '../core/AssetLoader';

export const MOON_DISTANCE_KM = 384400;
export const MOON_DIAMETER_KM = 3474.8;

export type SkySwapBodyId =
  | 'moon'
  | 'mars'
  | 'venus'
  | 'neptune'
  | 'uranus'
  | 'saturn'
  | 'jupiter';

export interface SkySwapBodySpec {
  id: SkySwapBodyId;
  nameCn: string;
  nameEn: string;
  textureSlot: TextureSlotKey;
  normalSlot?: TextureSlotKey;
  diameterKm: number;
  tiltDeg: number;
  ringPitchDeg?: number;
  rotationRate: number;
  color: string;
  glowColor: string;
  limbAtmoColor: string;
  limbAtmoStrength: number;
  roughness: number;
  hasRings?: boolean;
  ringInnerFactor?: number;
  ringOuterFactor?: number;
  rocheLimitKm: number;
  rocheStatus: string;
  rocheSafe: boolean;
  scienceSummary: string;
}

export const SKY_SWAP_BODIES: readonly SkySwapBodySpec[] = [
  {
    id: 'moon',
    nameCn: '月球',
    nameEn: 'THE MOON (1.0× BASELINE)',
    textureSlot: 'moon',
    diameterKm: 3474.8,
    tiltDeg: 6.68,
    rotationRate: 0.004,
    color: '#cbd5e1',
    glowColor: '#d8e2ef',
    limbAtmoColor: '#cbd5e1',
    limbAtmoStrength: 0.0,
    roughness: 0.94,
    rocheLimitKm: 18470,
    rocheStatus: '安全轨道 · 远超洛希极限',
    rocheSafe: true,
    scienceSummary:
      '月球平均距地球约 384,400 公里，视直径仅约 0.52°（约一臂距离外一颗豌豆大小）。地球对月球的流体洛希极限约为 18,470 公里，目前轨距十分安全。',
  },
  {
    id: 'mars',
    nameCn: '火星',
    nameEn: 'MARS (1.95× MOON)',
    textureSlot: 'mars',
    normalSlot: 'marsNormal',
    diameterKm: 6779,
    tiltDeg: 25.19,
    rotationRate: 0.015,
    color: '#ea7a52',
    glowColor: '#f59f72',
    limbAtmoColor: '#d97748',
    limbAtmoStrength: 0.22,
    roughness: 0.9,
    rocheLimitKm: 16200,
    rocheStatus: '安全轨道 · 潮汐略强于月球',
    rocheSafe: true,
    scienceSummary:
      '若将火星移至月球轨道，它将化作一颗直径近 2 倍（约 1.01°）的明亮铁锈色行星，南半球的暗色玄武岩高原与极地冰冠肉眼清晰可见。',
  },
  {
    id: 'venus',
    nameCn: '金星',
    nameEn: 'VENUS (3.48× MOON)',
    textureSlot: 'venus',
    diameterKm: 12104,
    tiltDeg: 177.4,
    rotationRate: -0.005,
    color: '#f5d28c',
    glowColor: '#ffe3a8',
    limbAtmoColor: '#ffe4ad',
    limbAtmoStrength: 0.38,
    roughness: 0.8,
    rocheLimitKm: 18600,
    rocheStatus: '双行星系统 · 强烈全球大潮',
    rocheSafe: true,
    scienceSummary:
      '金星体积几乎与地球相当。由于浓密硫酸云反照率高达 0.77，它在夜空中的亮度将是满月的 20 余倍，足以把夜间海湾照亮如黄昏。',
  },
  {
    id: 'neptune',
    nameCn: '海王星',
    nameEn: 'NEPTUNE (14.2× MOON)',
    textureSlot: 'neptune',
    diameterKm: 49244,
    tiltDeg: 28.32,
    rotationRate: 0.024,
    color: '#5b8cff',
    glowColor: '#7ca8ff',
    limbAtmoColor: '#4d8eff',
    limbAtmoStrength: 0.42,
    roughness: 0.75,
    rocheLimitKm: 98000,
    rocheStatus: '主从反转 · 地球沦为其卫星',
    rocheSafe: true,
    scienceSummary:
      '海王星质量约是地球的 17 倍，视直径达 7.3°！在此距离下其实变成了“地球围绕海王星公转”，深邃钴蓝色风暴带与暗斑横亘天际。',
  },
  {
    id: 'uranus',
    nameCn: '天王星',
    nameEn: 'URANUS (14.6× MOON)',
    textureSlot: 'uranus',
    diameterKm: 50724,
    tiltDeg: 97.77,
    ringPitchDeg: 16,
    rotationRate: -0.022,
    color: '#7dd3fc',
    glowColor: '#a5f3fc',
    limbAtmoColor: '#8be9fd',
    limbAtmoStrength: 0.38,
    roughness: 0.74,
    hasRings: true,
    ringInnerFactor: 1.48,
    ringOuterFactor: 1.85,
    rocheLimitKm: 95000,
    rocheStatus: '主从反转 · 极昼极夜潮汐锁定',
    rocheSafe: true,
    scienceSummary:
      '天王星像一只“侧躺滚动”的冰蓝色巨球，带着纤细垂直光环悬在夜空中，视直径约 7.6°，几乎相当于 15 轮满月并排。',
  },
  {
    id: 'saturn',
    nameCn: '土星',
    nameEn: 'SATURN (33.5× MOON + RINGS)',
    textureSlot: 'saturn',
    diameterKm: 116460,
    tiltDeg: 26.73,
    ringPitchDeg: 26,
    rotationRate: 0.032,
    color: '#ebd29c',
    glowColor: '#f5dfa6',
    limbAtmoColor: '#f3d9a4',
    limbAtmoStrength: 0.26,
    roughness: 0.78,
    hasRings: true,
    ringInnerFactor: 1.28,
    ringOuterFactor: 2.4,
    rocheLimitKm: 147000,
    rocheStatus: '震撼满天 · 光环横跨约 40° 天穹',
    rocheSafe: true,
    scienceSummary:
      '土星本体视直径高达 17.4°，而主光环外缘更是横跨约 40.6°——相当于直接占据半面夜空！地球自身其实正位于土星庞大的冰环系统外缘附近。',
  },
  {
    id: 'jupiter',
    nameCn: '木星',
    nameEn: 'JUPITER (40.2× MOON)',
    textureSlot: 'jupiter',
    diameterKm: 139820,
    tiltDeg: 3.13,
    rotationRate: 0.038,
    color: '#e2a876',
    glowColor: '#f4c08d',
    limbAtmoColor: '#e6b280',
    limbAtmoStrength: 0.28,
    roughness: 0.76,
    rocheLimitKm: 175000,
    rocheStatus: '高危潮汐 · 比木卫一更靠近木星',
    rocheSafe: false,
    scienceSummary:
      '木星直径约为月球的 40.2 倍（视直径 21.0°），大红斑清晰逼真如悬顶巨眼！38.4 万公里甚至比木卫一轨道（42.2 万公里）更近，剧烈潮汐拉扯会撕裂地壳并引发全球火山喷发。',
  },
];

export const SKY_SWAP_BY_ID: Record<SkySwapBodyId, SkySwapBodySpec> = Object.fromEntries(
  SKY_SWAP_BODIES.map((spec) => [spec.id, spec]),
) as Record<SkySwapBodyId, SkySwapBodySpec>;

export function computeAngularDiameterDeg(diameterKm: number): number {
  const ratio = Math.min(0.999, (diameterKm * 0.5) / MOON_DISTANCE_KM);
  return 2 * THREE_RAD_TO_DEG(Math.asin(ratio));
}

function THREE_RAD_TO_DEG(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function getPhaseNameCn(phaseDeg: number): string {
  const norm = ((phaseDeg % 360) + 360) % 360;
  if (norm < 22.5 || norm >= 337.5) return '新月相 (背光)';
  if (norm < 67.5) return '娥眉月相';
  if (norm < 112.5) return '上弦月相';
  if (norm < 157.5) return '盈凸月相';
  if (norm < 202.5) return '满月相 (正照)';
  if (norm < 247.5) return '亏凸月相';
  if (norm < 292.5) return '下弦月相';
  return '残月相';
}
