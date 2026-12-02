import * as THREE from 'three';

export type DiveBodyId = 'jupiter' | 'saturn';

export interface AtmosphereLayerSpec {
  id: string;
  nameCn: string;
  nameEn: string;
  minDepthKm: number;
  maxDepthKm: number;
  composition: string[];
  phenomenonHint: string;
  description: string;
  badgeColor: string;
}

export interface DepthStop {
  depthKm: number;
  pressureBar: number;
  tempC: number;
  windKmh: number;
  zenithColor: string;
  horizonColor: string;
  nadirColor: string;
  cloudColorA: string;
  cloudColorB: string;
  fogColor: string;
  fogDensity: number;
  sunVisibility: number;
  starVisibility: number;
  cloudOpacity: number;
}

export interface GasGiantAtmosphereSpec {
  bodyId: DiveBodyId;
  nameCn: string;
  nameEn: string;
  maxDepthKm: number;
  layers: AtmosphereLayerSpec[];
  stops: DepthStop[];
  quickZones: Array<{ label: string; depthKm: number }>;
}

export interface AtmosphereSample {
  bodyId: DiveBodyId;
  bodyNameCn: string;
  bodyNameEn: string;
  depthKm: number;
  pressureBar: number;
  tempC: number;
  windKmh: number;
  activeLayer: AtmosphereLayerSpec;
  zenithColor: THREE.Color;
  horizonColor: THREE.Color;
  nadirColor: THREE.Color;
  cloudColorA: THREE.Color;
  cloudColorB: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunVisibility: number;
  starVisibility: number;
  cloudOpacity: number;
  headlightStrength: number;
  lightningProbability: number;
  shakeIntensity: number;
  dangerLevel: number;
}

export const DIVE_ATMOSPHERE_DATA: Record<DiveBodyId, GasGiantAtmosphereSpec> = {
  jupiter: {
    bodyId: 'jupiter',
    nameCn: '木星',
    nameEn: 'JUPITER',
    maxDepthKm: 1600,
    quickZones: [
      { label: '氨冰云 60km', depthKm: 60 },
      { label: '硫氢铵 260km', depthKm: 260 },
      { label: '深水暗区 760km', depthKm: 760 },
      { label: '超临界 1420km', depthKm: 1420 },
    ],
    layers: [
      {
        id: 'jupiter-ammonia',
        nameCn: '高层氨冰云',
        nameEn: 'AMMONIA ICE DECK',
        minDepthKm: 0,
        maxDepthKm: 150,
        composition: ['氢气 (H₂ 89%)', '氦气 (He 10%)', '氨冰晶 (NH₃)'],
        phenomenonHint: '明亮奶油白与淡赭色高速横风，上方隐约可见深空与微弱太阳',
        description:
          '探测器刚穿入木星对流层顶，明亮的氨冰晶卷云在时速超过 400 公里的赤道急流中翻飞，头顶仍能透过稀薄雾霾窥见暗淡星光与遥远太阳。',
        badgeColor: '#fde68a',
      },
      {
        id: 'jupiter-nh4sh',
        nameCn: '硫化氢铵云层',
        nameEn: 'AMMONIUM HYDROSULFIDE',
        minDepthKm: 150,
        maxDepthKm: 400,
        composition: ['硫化氢铵 (NH₄SH)', '磷化氢 / 硫化物', '高压氢氦'],
        phenomenonHint: '琥珀橙与铁锈红翻滚风暴，能见度骤降并伴随超级高空闪电',
        description:
          '下潜进入致密的硫化氢铵风暴层，阳光被厚重赤褐色云墙迅速吞噬；氨与水汽对流撕裂出比地球闪电强数千倍的巨型雷暴。',
        badgeColor: '#fb923c',
      },
      {
        id: 'jupiter-water-abyss',
        nameCn: '深层水云与高压暗区',
        nameEn: 'DEEP WATER & DARK ABYSS',
        minDepthKm: 400,
        maxDepthKm: 1200,
        composition: ['高压水冰 / 液氨雨', '超致密氢氦', '微量甲烷'],
        phenomenonHint: '阳光彻底消失，探测器自动开启探照灯照亮呼啸雨滴与冰晶',
        description:
          '外界陷入永恒的深靛黑夜，气压急剧飙升至数百个地球大气压；探测器强光探照灯自动激活，光束中水滴与氨雨在极端风切变里呼啸掠过。',
        badgeColor: '#60a5fa',
      },
      {
        id: 'jupiter-supercritical',
        nameCn: '超临界流体边缘',
        nameEn: 'SUPERCRITICAL BOUNDARY',
        minDepthKm: 1200,
        maxDepthKm: 1600,
        composition: ['超临界氢氦流体', '高温电离氨/水', '金属前驱态气体'],
        phenomenonHint: '极端高温高压警报触发，气液界线完全消失且机身剧烈抖动',
        description:
          '如同 1995 年伽利略号探测器最终命运——此处温度突破千度、气压逾数千 bar，气体被压缩成既非气态也非液态的超临界高温流体，任何已知探测器都将在此气化解体。',
        badgeColor: '#f87171',
      },
    ],
    stops: [
      {
        depthKm: 0,
        pressureBar: 0.1,
        tempC: -145,
        windKmh: 420,
        zenithColor: '#0c1428',
        horizonColor: '#d9be94',
        nadirColor: '#8d643c',
        cloudColorA: '#f5ebd4',
        cloudColorB: '#d19c68',
        fogColor: '#9c7752',
        fogDensity: 0.008,
        sunVisibility: 0.9,
        starVisibility: 0.78,
        cloudOpacity: 0.62,
      },
      {
        depthKm: 150,
        pressureBar: 1.8,
        tempC: -58,
        windKmh: 540,
        zenithColor: '#3a2414',
        horizonColor: '#c97838',
        nadirColor: '#6b2712',
        cloudColorA: '#e4a86c',
        cloudColorB: '#9e4722',
        fogColor: '#8b4724',
        fogDensity: 0.018,
        sunVisibility: 0.25,
        starVisibility: 0.08,
        cloudOpacity: 0.78,
      },
      {
        depthKm: 400,
        pressureBar: 12.5,
        tempC: 42,
        windKmh: 620,
        zenithColor: '#24110e',
        horizonColor: '#6e2816',
        nadirColor: '#12182c',
        cloudColorA: '#b84f26',
        cloudColorB: '#4a1b14',
        fogColor: '#4c2018',
        fogDensity: 0.032,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.85,
      },
      {
        depthKm: 800,
        pressureBar: 240,
        tempC: 310,
        windKmh: 490,
        zenithColor: '#040814',
        horizonColor: '#0b1936',
        nadirColor: '#02040a',
        cloudColorA: '#182b52',
        cloudColorB: '#081024',
        fogColor: '#071126',
        fogDensity: 0.044,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.88,
      },
      {
        depthKm: 1200,
        pressureBar: 980,
        tempC: 690,
        windKmh: 380,
        zenithColor: '#06060e',
        horizonColor: '#1a0c18',
        nadirColor: '#140406',
        cloudColorA: '#26152b',
        cloudColorB: '#0c0814',
        fogColor: '#140914',
        fogDensity: 0.052,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.9,
      },
      {
        depthKm: 1600,
        pressureBar: 3600,
        tempC: 1380,
        windKmh: 290,
        zenithColor: '#160508',
        horizonColor: '#3a0d12',
        nadirColor: '#220407',
        cloudColorA: '#541718',
        cloudColorB: '#1c0609',
        fogColor: '#29090d',
        fogDensity: 0.06,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.92,
      },
    ],
  },
  saturn: {
    bodyId: 'saturn',
    nameCn: '土星',
    nameEn: 'SATURN',
    maxDepthKm: 1600,
    quickZones: [
      { label: '氨冰云 60km', depthKm: 60 },
      { label: '硫氢铵 260km', depthKm: 260 },
      { label: '深水暗区 760km', depthKm: 760 },
      { label: '超临界 1420km', depthKm: 1420 },
    ],
    layers: [
      {
        id: 'saturn-ammonia',
        nameCn: '高层氨冰云',
        nameEn: 'AMMONIA HAZE & CLOUDS',
        minDepthKm: 0,
        maxDepthKm: 150,
        composition: ['氢气 (H₂ 96%)', '氦气 (He 3%)', '氨冰雾霾'],
        phenomenonHint: '温润金奶油色柔雾与极强超音速赤道喷流，天顶可见微弱太阳与光环余晖',
        description:
          '土星重力加速度较木星弱，因此大气垂直分层更为舒展；在时速高达 1,400 公里的赤道狂风中，淡金色氨冰霾雾温柔地流淌。',
        badgeColor: '#fef08a',
      },
      {
        id: 'saturn-nh4sh',
        nameCn: '硫化氢铵云层',
        nameEn: 'AMMONIUM HYDROSULFIDE',
        minDepthKm: 150,
        maxDepthKm: 400,
        composition: ['硫化氢铵云', '碳氢烟雾', '高压氢氦'],
        phenomenonHint: '浓郁金褐与锈橙翻滚风暴，巨型“巨龙风暴”级高空闪电频发',
        description:
          '越过上层霾雾后风暴骤然加剧，土星的巨型静电放电能量可比肩地球强雷暴的万倍，橙红色云墙在闪电照耀下起伏翻滚。',
        badgeColor: '#f59e0b',
      },
      {
        id: 'saturn-water-abyss',
        nameCn: '深层水云与高压暗区',
        nameEn: 'DEEP WATER & HIGH PRESSURE',
        minDepthKm: 400,
        maxDepthKm: 1200,
        composition: ['深层过冷水冰云', '液态氨水滴', '致密分子氢'],
        phenomenonHint: '彻底无光的深青黑深渊，探测器探照灯自动点亮穿行水冰雨幕',
        description:
          '外界光芒已衰减为零，探测器的强力探照灯穿透高压水云与氨雨微粒，外界压力迅速攀升至数百 bar。',
        badgeColor: '#38bdf8',
      },
      {
        id: 'saturn-supercritical',
        nameCn: '超临界流体边缘',
        nameEn: 'SUPERCRITICAL TRANSITION',
        minDepthKm: 1200,
        maxDepthKm: 1600,
        composition: ['超临界氢氦', '高温电离水汽', '沉降氦滴前驱区'],
        phenomenonHint: '超高温高压极限警报，探测器承受剧烈湍流与过热辐射',
        description:
          '类似卡西尼号“宏伟终章”冲入土星大气的深处边界，氢分子被压成炽热均匀的超临界流体，温度已远超熔化钛合金的极限。',
        badgeColor: '#f87171',
      },
    ],
    stops: [
      {
        depthKm: 0,
        pressureBar: 0.1,
        tempC: -175,
        windKmh: 1120,
        zenithColor: '#0e162a',
        horizonColor: '#e2cfa1',
        nadirColor: '#9c8353',
        cloudColorA: '#f4ebd0',
        cloudColorB: '#cfb784',
        fogColor: '#a89268',
        fogDensity: 0.007,
        sunVisibility: 0.85,
        starVisibility: 0.72,
        cloudOpacity: 0.58,
      },
      {
        depthKm: 150,
        pressureBar: 1.4,
        tempC: -92,
        windKmh: 1380,
        zenithColor: '#3b2b18',
        horizonColor: '#c99448',
        nadirColor: '#6d3e1c',
        cloudColorA: '#e4be7a',
        cloudColorB: '#9e6632',
        fogColor: '#8d6234',
        fogDensity: 0.017,
        sunVisibility: 0.2,
        starVisibility: 0.05,
        cloudOpacity: 0.76,
      },
      {
        depthKm: 400,
        pressureBar: 9.5,
        tempC: 18,
        windKmh: 1460,
        zenithColor: '#22150e',
        horizonColor: '#753d1c',
        nadirColor: '#101b30',
        cloudColorA: '#b56c36',
        cloudColorB: '#4a2618',
        fogColor: '#4c2c1c',
        fogDensity: 0.03,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.84,
      },
      {
        depthKm: 800,
        pressureBar: 190,
        tempC: 260,
        windKmh: 980,
        zenithColor: '#040914',
        horizonColor: '#0d1f3a',
        nadirColor: '#02050c',
        cloudColorA: '#1c3358',
        cloudColorB: '#081224',
        fogColor: '#081428',
        fogDensity: 0.042,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.88,
      },
      {
        depthKm: 1200,
        pressureBar: 740,
        tempC: 590,
        windKmh: 760,
        zenithColor: '#060710',
        horizonColor: '#1b1020',
        nadirColor: '#130508',
        cloudColorA: '#2a1a32',
        cloudColorB: '#0d0916',
        fogColor: '#150b16',
        fogDensity: 0.05,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.9,
      },
      {
        depthKm: 1600,
        pressureBar: 2700,
        tempC: 1180,
        windKmh: 580,
        zenithColor: '#160609',
        horizonColor: '#3a1114',
        nadirColor: '#220508',
        cloudColorA: '#54201c',
        cloudColorB: '#1c080a',
        fogColor: '#2a0b0e',
        fogDensity: 0.058,
        sunVisibility: 0.0,
        starVisibility: 0.0,
        cloudOpacity: 0.92,
      },
    ],
  },
};

const cA = new THREE.Color();
const cB = new THREE.Color();

function lerpColorHex(hexA: string, hexB: string, t: number, out: THREE.Color): THREE.Color {
  cA.set(hexA);
  cB.set(hexB);
  return out.copy(cA).lerp(cB, t);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function sampleAtmosphere(
  bodyId: DiveBodyId,
  depthKm: number,
  elapsedSec: number,
): AtmosphereSample {
  const spec = DIVE_ATMOSPHERE_DATA[bodyId];
  const d = Math.max(0, Math.min(spec.maxDepthKm, depthKm));
  const stops = spec.stops;

  let i0 = 0;
  let i1 = stops.length - 1;
  for (let i = 0; i < stops.length - 1; i++) {
    if (d >= stops[i].depthKm && d <= stops[i + 1].depthKm) {
      i0 = i;
      i1 = i + 1;
      break;
    }
  }

  const s0 = stops[i0];
  const s1 = stops[i1];
  const span = Math.max(1, s1.depthKm - s0.depthKm);
  const t = Math.max(0, Math.min(1, (d - s0.depthKm) / span));

  // Exponential interpolation for pressure so bar values climb smoothly across magnitudes
  const logP0 = Math.log(Math.max(0.01, s0.pressureBar));
  const logP1 = Math.log(Math.max(0.01, s1.pressureBar));
  const pressureBar = Math.exp(logP0 + (logP1 - logP0) * t);

  const tempC = s0.tempC + (s1.tempC - s0.tempC) * t;
  const baseWind = s0.windKmh + (s1.windKmh - s0.windKmh) * t;
  const gust = Math.sin(elapsedSec * 1.4 + d * 0.03) * 18 + Math.cos(elapsedSec * 2.7) * 9;
  const windKmh = Math.max(40, baseWind + gust);

  let activeLayer = spec.layers[spec.layers.length - 1];
  for (const layer of spec.layers) {
    if (d >= layer.minDepthKm && d <= layer.maxDepthKm) {
      activeLayer = layer;
      break;
    }
  }

  const headlightStrength = smoothstep(370, 450, d);
  const lightningProbability =
    d >= 130 && d <= 720
      ? smoothstep(130, 210, d) * (1 - smoothstep(420, 720, d))
      : 0;
  const dangerLevel = smoothstep(1180, 1520, d);
  const stormShake = smoothstep(140, 320, d) * (1 - smoothstep(460, 760, d)) * 0.018;
  const deepShake = smoothstep(1150, 1580, d) * 0.068;
  const shakeIntensity = 0.004 + stormShake + deepShake;

  return {
    bodyId,
    bodyNameCn: spec.nameCn,
    bodyNameEn: spec.nameEn,
    depthKm: d,
    pressureBar,
    tempC,
    windKmh,
    activeLayer,
    zenithColor: lerpColorHex(s0.zenithColor, s1.zenithColor, t, new THREE.Color()),
    horizonColor: lerpColorHex(s0.horizonColor, s1.horizonColor, t, new THREE.Color()),
    nadirColor: lerpColorHex(s0.nadirColor, s1.nadirColor, t, new THREE.Color()),
    cloudColorA: lerpColorHex(s0.cloudColorA, s1.cloudColorA, t, new THREE.Color()),
    cloudColorB: lerpColorHex(s0.cloudColorB, s1.cloudColorB, t, new THREE.Color()),
    fogColor: lerpColorHex(s0.fogColor, s1.fogColor, t, new THREE.Color()),
    fogDensity: s0.fogDensity + (s1.fogDensity - s0.fogDensity) * t,
    sunVisibility: s0.sunVisibility + (s1.sunVisibility - s0.sunVisibility) * t,
    starVisibility: s0.starVisibility + (s1.starVisibility - s0.starVisibility) * t,
    cloudOpacity: s0.cloudOpacity + (s1.cloudOpacity - s0.cloudOpacity) * t,
    headlightStrength,
    lightningProbability,
    shakeIntensity,
    dangerLevel,
  };
}
