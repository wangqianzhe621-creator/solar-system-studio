import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CELESTIAL_DATA, type CelestialBodyData } from '../data/celestialData';
import { disposeObject3D } from '../core/dispose';
import { createGlowTexture, createStarSpriteTexture } from '../core/ProceduralTextures';
import type { QualityTier } from '../core/QualityManager';
import { BaseScene, type SceneContext, type SceneSwitchParams } from './BaseScene';
import { SolarStormEffect } from './SolarStormEffect';
import {
  BlackHoleCatastrophe,
  type BlackHolePresetId,
  type CatastropheCameraMode,
  type CatastropheStateSnapshot,
} from '../simulation/BlackHoleCatastrophe';

import sunVertShader from '../shaders/sun.vert.glsl?raw';
import sunFragShader from '../shaders/sun.frag.glsl?raw';
import earthVertShader from '../shaders/earth.vert.glsl?raw';
import earthFragShader from '../shaders/earth.frag.glsl?raw';
import atmosphereVertShader from '../shaders/atmosphere.vert.glsl?raw';
import atmosphereFragShader from '../shaders/atmosphere.frag.glsl?raw';
import saturnRingVertShader from '../shaders/saturnRing.vert.glsl?raw';
import saturnRingFragShader from '../shaders/saturnRing.frag.glsl?raw';

export interface OverviewSettingsSnapshot {
  isPlaying: boolean;
  speedMultiplier: number;
  showOrbits: boolean;
  showLabels: boolean;
  showAsteroids: boolean;
}

export interface SolarOverviewCallbacks {
  getSettings: () => OverviewSettingsSnapshot;
  onSelectBody: (body: CelestialBodyData | null) => void;
  onSolarStormStateChange?: (active: boolean, phaseText: string) => void;
  onCatastropheUpdate?: (snapshot: CatastropheStateSnapshot) => void;
  onEuropaProximityChange?: (near: boolean) => void;
}

interface BodyNode {
  data: CelestialBodyData;
  group: THREE.Group;
  tiltGroup: THREE.Group | null;
  mesh: THREE.Mesh;
  cloudMesh: THREE.Mesh | null;
  orbitLine: THREE.LineLoop | null;
  angle: number;
  prevWorldPos: THREE.Vector3;
  labelEl: HTMLDivElement;
}

interface MoonEclipseEntry {
  parentId: string;
  uEclipseSunPos: { value: THREE.Vector3 };
  uEclipseOccluderPos: { value: THREE.Vector3 };
  uEclipseOccluderRadius: { value: number };
  uEclipseUmbraTint: { value: THREE.Vector3 };
}

export class SolarOverviewScene extends BaseScene {
  readonly id = 'overview' as const;
  readonly camera: THREE.PerspectiveCamera;

  private readonly labelsLayer: HTMLElement;
  private readonly callbacks: SolarOverviewCallbacks;

  private context!: SceneContext;
  private controls!: OrbitControls;

  private readonly bodies = new Map<string, BodyNode>();
  private readonly clickTargets: THREE.Mesh[] = [];
  private readonly moonEclipseEntries: MoonEclipseEntry[] = [];
  private asteroidBeltGroup = new THREE.Group();
  private starsPoints: THREE.Points | null = null;
  private sunShaderMat: THREE.ShaderMaterial | null = null;
  private earthShaderMat: THREE.ShaderMaterial | null = null;
  private earthAtmoMat: THREE.ShaderMaterial | null = null;
  private sunLight: THREE.PointLight | null = null;
  private sunGlowSprite: THREE.Sprite | null = null;
  private saturnRingMat: THREE.ShaderMaterial | null = null;
  private solarStorm: SolarStormEffect | null = null;
  private catastrophe: BlackHoleCatastrophe | null = null;

  private isPlaying = true;
  private speedMultiplier = 1.0;
  private showOrbits = true;
  private showLabels = true;
  private showAsteroids = true;
  private selectedId: string | null = null;

  private isFlying = false;
  private flyStartTime = 0;
  private readonly flyDuration = 1.1;
  private readonly flyFromPos = new THREE.Vector3();
  private readonly flyFromTarget = new THREE.Vector3();
  private readonly flyToOffset = new THREE.Vector3();
  private readonly overviewPos = new THREE.Vector3(0, 88, 175);
  private readonly overviewTarget = new THREE.Vector3(0, 0, 0);

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();
  private readonly worldPos = new THREE.Vector3();
  private readonly labelWorldPos = new THREE.Vector3();
  private readonly europaWorldPos = new THREE.Vector3();
  private nearEuropa = false;
  private downX = 0;
  private downY = 0;

  constructor(labelsLayer: HTMLElement, callbacks: SolarOverviewCallbacks) {
    super();
    this.labelsLayer = labelsLayer;
    this.callbacks = callbacks;
    this.camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      3600,
    );
    this.camera.position.copy(this.overviewPos);
  }

  mount(context: SceneContext, params?: SceneSwitchParams): void {
    this.context = context;
    const settings = this.callbacks.getSettings();
    this.isPlaying = settings.isPlaying;
    this.speedMultiplier = settings.speedMultiplier;
    this.showOrbits = settings.showOrbits;
    this.showLabels = settings.showLabels;
    this.showAsteroids = settings.showAsteroids;
    this.labelsLayer.style.display = this.showLabels ? 'block' : 'none';

    this.controls = new OrbitControls(this.camera, context.engine.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 1.15;
    this.controls.maxDistance = 520;
    this.controls.target.copy(this.overviewTarget);
    this.controls.addEventListener('start', this.handleControlStart);

    this.setupLighting();
    this.buildDeepSpace();
    this.buildSolarBodies();
    this.buildAsteroidBelt();

    this.solarStorm = new SolarStormEffect(this.scene, {
      onStateChange: (active, phaseText) => {
        this.callbacks.onSolarStormStateChange?.(active, phaseText);
      },
    });

    this.catastrophe = new BlackHoleCatastrophe({
      scene: this.scene,
      camera: this.camera,
      engine: context.engine,
      bodies: this.bodies,
      earthShaderMat: this.earthShaderMat,
      sunGlowSprite: this.sunGlowSprite,
      onUpdate: (snapshot) => {
        this.callbacks.onCatastropheUpdate?.(snapshot);
      },
    });

    const domEl = context.engine.domElement;
    domEl.addEventListener('pointerdown', this.handlePointerDown);
    domEl.addEventListener('pointerup', this.handlePointerUp);

    if (params?.bodyId && this.bodies.has(params.bodyId)) {
      this.selectBody(params.bodyId, true);
    } else {
      this.callbacks.onSelectBody(null);
    }
  }

  private setupLighting(): void {
    this.sunLight = new THREE.PointLight(0xfff6e5, 3.2, 0, 0.05);
    this.sunLight.position.set(0, 0, 0);
    this.scene.add(this.sunLight);

    const ambientLight = new THREE.AmbientLight(0x283856, 0.3);
    this.scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0x3a527a, 0x0b1020, 0.14);
    this.scene.add(hemiLight);
  }

  private buildDeepSpace(): void {
    const milkyWayTex = this.context.assetLoader.getTexture('milkyWay');
    if (milkyWayTex) {
      const domeGeo = new THREE.SphereGeometry(1650, 48, 32);
      const domeMat = new THREE.MeshBasicMaterial({
        map: milkyWayTex,
        color: 0x92a6cc,
        side: THREE.BackSide,
        depthWrite: false,
      });
      this.scene.add(new THREE.Mesh(domeGeo, domeMat));
    }

    this.createStarfield(this.context.qualityManager.getConfig().starMultiplier);
  }

  private createStarfield(multiplier: number): void {
    if (this.starsPoints) {
      this.scene.remove(this.starsPoints);
      this.starsPoints.geometry.dispose();
      const mat = this.starsPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.starsPoints = null;
    }

    const starCount = Math.round(3000 * multiplier);
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);

    const palette = [
      new THREE.Color(0xcbdfff),
      new THREE.Color(0xffffff),
      new THREE.Color(0xfff1d6),
      new THREE.Color(0xffd2a6),
      new THREE.Color(0x9ec5ff),
    ];

    for (let i = 0; i < starCount; i++) {
      const r = 520 + Math.random() * 980;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      const col = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.52 + Math.random() * 0.48;
      colors[i * 3] = col.r * brightness;
      colors[i * 3 + 1] = col.g * brightness;
      colors[i * 3 + 2] = col.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 2.3,
      map: createStarSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      sizeAttenuation: true,
      depthWrite: false,
    });

    this.starsPoints = new THREE.Points(geo, mat);
    this.scene.add(this.starsPoints);
  }

  private createOrbitRing(radius: number, color: number, opacity: number): THREE.LineLoop {
    const segments = 180;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    return new THREE.LineLoop(geo, mat);
  }

  private buildSolarBodies(): void {
    const loader = this.context.assetLoader;

    CELESTIAL_DATA.forEach((data, idx) => {
      const group = new THREE.Group();
      const initialAngle = data.distance > 0 ? idx * 1.35 + 0.6 : 0;

      let mesh: THREE.Mesh;
      let cloudMesh: THREE.Mesh | null = null;
      let tiltGroup: THREE.Group | null = null;

      if (data.id === 'sun') {
        const sunTex = loader.getTexture('sun');
        const sunGeo = new THREE.SphereGeometry(data.radius, 64, 48);
        this.sunShaderMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uSunMap: { value: sunTex ?? null },
            uHasMap: { value: sunTex ? 1.0 : 0.0 },
          },
          vertexShader: sunVertShader,
          fragmentShader: sunFragShader,
        });
        mesh = new THREE.Mesh(sunGeo, this.sunShaderMat);
        group.add(mesh);

        const glowTex = createGlowTexture(
          'rgba(255, 240, 175, 0.92)',
          'rgba(255, 140, 30, 0.42)',
          'rgba(255, 65, 10, 0.08)',
        );
        const glowSprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTex,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
          }),
        );
        glowSprite.scale.set(data.radius * 4.4, data.radius * 4.4, 1);
        this.sunGlowSprite = glowSprite;
        group.add(glowSprite);
      } else {
        tiltGroup = new THREE.Group();
        tiltGroup.rotation.z = THREE.MathUtils.degToRad(data.tilt);

        if (data.id === 'earth') {
          const geo = new THREE.SphereGeometry(data.radius, 64, 48);
          const normalTex = loader.getTexture('earthNormal');
          const mat = new THREE.ShaderMaterial({
            uniforms: {
              uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
              uDayMap: { value: loader.getTexture('earthDay') ?? null },
              uNightMap: { value: loader.getTexture('earthNight') ?? null },
              uNormalMap: { value: normalTex ?? null },
              uSpecularMap: { value: loader.getTexture('earthSpecular') ?? null },
              uHasNormalMap: { value: normalTex ? 1.0 : 0.0 },
              uNormalScale: { value: 0.42 },
              uFreezeFactor: { value: 0.0 },
            },
            vertexShader: earthVertShader,
            fragmentShader: earthFragShader,
          });
          this.earthShaderMat = mat;
          mesh = new THREE.Mesh(geo, mat);
          tiltGroup.add(mesh);

          const cloudsTex = loader.getTexture('earthClouds');
          if (cloudsTex) {
            const cGeo = new THREE.SphereGeometry(data.radius * 1.016, 64, 48);
            const cMat = new THREE.MeshStandardMaterial({
              color: 0xf8fbff,
              alphaMap: cloudsTex,
              transparent: true,
              opacity: 0.88,
              roughness: 0.9,
              metalness: 0.0,
              depthWrite: false,
            });
            cloudMesh = new THREE.Mesh(cGeo, cMat);
            tiltGroup.add(cloudMesh);
          }

          const atmoGeo = new THREE.SphereGeometry(data.radius * 1.13, 48, 40);
          this.earthAtmoMat = new THREE.ShaderMaterial({
            uniforms: {
              uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
            },
            vertexShader: atmosphereVertShader,
            fragmentShader: atmosphereFragShader,
            blending: THREE.AdditiveBlending,
            side: THREE.BackSide,
            transparent: true,
            depthWrite: false,
          });
          tiltGroup.add(new THREE.Mesh(atmoGeo, this.earthAtmoMat));
        } else {
          const slotMap: Record<string, Parameters<typeof loader.getTexture>[0]> = {
            mercury: 'mercury',
            venus: 'venus',
            moon: 'moon',
            mars: 'mars',
            jupiter: 'jupiter',
            europa: 'europa',
            saturn: 'saturn',
            uranus: 'uranus',
            neptune: 'neptune',
          };
          const tex = loader.getTexture(slotMap[data.id]);
          const geo = new THREE.SphereGeometry(data.radius, 64, 48);
          const roughnessByBody: Record<string, number> = {
            mercury: 0.92,
            moon: 0.93,
            mars: 0.9,
            venus: 0.82,
            jupiter: 0.78,
            europa: 0.5,
            saturn: 0.8,
            uranus: 0.76,
            neptune: 0.76,
          };
          const matParams: THREE.MeshStandardMaterialParameters = {
            map: tex ?? null,
            roughness: roughnessByBody[data.id] ?? 0.85,
            metalness: 0.04,
          };

          if (data.id === 'mars') {
            const marsNorm = loader.getTexture('marsNormal');
            if (marsNorm) {
              matParams.normalMap = marsNorm;
              matParams.normalScale = new THREE.Vector2(0.45, 0.45);
            }
          }

          const stdMat = new THREE.MeshStandardMaterial(matParams);
          if (data.parent) {
            const parentNode = this.bodies.get(data.parent);
            const entry: MoonEclipseEntry = {
              parentId: data.parent,
              uEclipseSunPos: { value: new THREE.Vector3(0, 0, 0) },
              uEclipseOccluderPos: { value: new THREE.Vector3() },
              uEclipseOccluderRadius: { value: parentNode ? parentNode.data.radius : 0 },
              uEclipseUmbraTint: {
                value:
                  data.id === 'moon'
                    ? new THREE.Vector3(0.03, 0.007, 0.003)
                    : new THREE.Vector3(0.0, 0.0, 0.0),
              },
            };
            this.moonEclipseEntries.push(entry);

            stdMat.customProgramCacheKey = () => 'moon-eclipse-v1';
            stdMat.onBeforeCompile = (shader) => {
              shader.uniforms.uEclipseSunPos = entry.uEclipseSunPos;
              shader.uniforms.uEclipseOccluderPos = entry.uEclipseOccluderPos;
              shader.uniforms.uEclipseOccluderRadius = entry.uEclipseOccluderRadius;
              shader.uniforms.uEclipseUmbraTint = entry.uEclipseUmbraTint;

              shader.vertexShader = shader.vertexShader
                .replace(
                  '#include <common>',
                  '#include <common>\nvarying vec3 vEclipseWorldPos;\n',
                )
                .replace(
                  '#include <project_vertex>',
                  '#include <project_vertex>\nvEclipseWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n',
                );

              shader.fragmentShader = shader.fragmentShader
                .replace(
                  '#include <common>',
                  `#include <common>
varying vec3 vEclipseWorldPos;
uniform vec3 uEclipseSunPos;
uniform vec3 uEclipseOccluderPos;
uniform float uEclipseOccluderRadius;
uniform vec3 uEclipseUmbraTint;
`,
                )
                .replace(
                  '#include <lights_fragment_end>',
                  `#include <lights_fragment_end>
{
  if ( uEclipseOccluderRadius > 0.001 ) {
    vec3 eToSun = uEclipseSunPos - vEclipseWorldPos;
    float eSunDist = length( eToSun );
    vec3 eL = eToSun / max( eSunDist, 0.0001 );
    vec3 eToOcc = uEclipseOccluderPos - vEclipseWorldPos;
    float eProj = dot( eToOcc, eL );
    if ( eProj > 0.0 && eProj < eSunDist ) {
      vec3 eClosest = eToOcc - eL * eProj;
      float eDistAxis = length( eClosest );
      float ePenumbra = max( 0.08, eProj * 0.042 );
      float eLit = smoothstep(
        uEclipseOccluderRadius - ePenumbra,
        uEclipseOccluderRadius + ePenumbra,
        eDistAxis
      );
      vec3 eCol = mix( uEclipseUmbraTint, vec3( 1.0 ), eLit );
      reflectedLight.directDiffuse *= eCol;
      reflectedLight.directSpecular *= eLit;
    }
  }
}
`,
                );
            };
          }

          mesh = new THREE.Mesh(geo, stdMat);
          tiltGroup.add(mesh);

          if (data.id === 'saturn') {
            const innerR = data.radius * 1.28;
            const outerR = data.radius * 2.42;
            const ringGeo = new THREE.RingGeometry(innerR, outerR, 160);
            const posAttr = ringGeo.attributes.position;
            const uvAttr = ringGeo.attributes.uv;
            for (let i = 0; i < posAttr.count; i++) {
              const x = posAttr.getX(i);
              const y = posAttr.getY(i);
              const r = Math.sqrt(x * x + y * y);
              uvAttr.setXY(i, (r - innerR) / (outerR - innerR), 0.5);
            }

            this.saturnRingMat = new THREE.ShaderMaterial({
              uniforms: {
                uRingMap: { value: loader.getTexture('saturnRing') ?? null },
                uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
                uSaturnCenter: { value: new THREE.Vector3() },
                uSaturnRadius: { value: data.radius },
              },
              vertexShader: saturnRingVertShader,
              fragmentShader: saturnRingFragShader,
              side: THREE.DoubleSide,
              transparent: true,
              depthWrite: false,
            });
            const ringMesh = new THREE.Mesh(ringGeo, this.saturnRingMat);
            ringMesh.rotation.x = Math.PI / 2;
            tiltGroup.add(ringMesh);
          }

          if (data.id === 'uranus') {
            const ringGeo = new THREE.RingGeometry(data.radius * 1.48, data.radius * 1.82, 64);
            const ringMat = new THREE.MeshBasicMaterial({
              color: 0xa5f3fc,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.22,
              depthWrite: false,
            });
            const ringMesh = new THREE.Mesh(ringGeo, ringMat);
            ringMesh.rotation.x = Math.PI / 2;
            tiltGroup.add(ringMesh);
          }
        }

        group.add(tiltGroup);
      }

      const hitRadius = Math.max(data.radius * 1.45, 2.2);
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(hitRadius, 12, 12),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitMesh.userData.bodyId = data.id;
      group.add(hitMesh);
      this.clickTargets.push(hitMesh);

      let orbitLine: THREE.LineLoop | null = null;
      if (data.parent) {
        const parentNode = this.bodies.get(data.parent);
        if (parentNode) {
          orbitLine = this.createOrbitRing(data.distance, 0x64748b, 0.28);
          orbitLine.visible = this.showOrbits;
          parentNode.group.add(orbitLine);
          parentNode.group.add(group);
        }
      } else {
        if (data.distance > 0) {
          orbitLine = this.createOrbitRing(data.distance, 0x475569, 0.3);
          orbitLine.visible = this.showOrbits;
          this.scene.add(orbitLine);
        }
        this.scene.add(group);
      }

      group.position.set(
        Math.cos(initialAngle) * data.distance,
        0,
        Math.sin(initialAngle) * data.distance,
      );

      const labelEl = document.createElement('div');
      labelEl.className = 'planet-label';
      labelEl.innerHTML = `<span class="dot" style="background:${data.color}"></span><span>${data.nameCn}</span>`;
      labelEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectBody(data.id);
      });
      this.labelsLayer.appendChild(labelEl);

      this.bodies.set(data.id, {
        data,
        group,
        tiltGroup,
        mesh,
        cloudMesh,
        orbitLine,
        angle: initialAngle,
        prevWorldPos: new THREE.Vector3(),
        labelEl,
      });
    });
  }

  private buildAsteroidBelt(): void {
    this.asteroidBeltGroup = new THREE.Group();
    this.asteroidBeltGroup.visible = this.showAsteroids;

    const count = 1100;
    const geo = new THREE.DodecahedronGeometry(0.28, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x8e867c,
      roughness: 0.92,
      metalness: 0.08,
    });
    const instanced = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 53.5 + Math.random() * 7.0;
      const y = (Math.random() - 0.5) * 3.2;

      dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      dummy.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );
      const s = 0.45 + Math.random() * 1.45;
      dummy.scale.set(s, s * (0.65 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.5));
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);

      const shade = 0.65 + Math.random() * 0.45;
      color.setRGB(0.58 * shade, 0.54 * shade, 0.49 * shade);
      instanced.setColorAt(i, color);
    }

    instanced.instanceMatrix.needsUpdate = true;
    if (instanced.instanceColor) {
      instanced.instanceColor.needsUpdate = true;
    }
    this.asteroidBeltGroup.add(instanced);
    this.scene.add(this.asteroidBeltGroup);
  }

  private highlightOrbit(activeId: string | null): void {
    this.bodies.forEach((b) => {
      if (!b.orbitLine) return;
      const mat = b.orbitLine.material as THREE.LineBasicMaterial;
      const isSelected = b.data.id === activeId;
      mat.color.setHex(isSelected ? 0x38bdf8 : b.data.parent ? 0x64748b : 0x475569);
      mat.opacity = isSelected ? 0.88 : 0.3;
    });
  }

  selectBody(id: string, immediate = false): void {
    const body = this.bodies.get(id);
    if (!body) return;

    this.solarStorm?.releaseCamera();
    this.selectedId = id;
    this.highlightOrbit(id);
    this.bodies.forEach((b) => {
      b.labelEl.classList.toggle('active', b.data.id === id);
    });
    this.callbacks.onSelectBody(body.data);

    this.scene.updateMatrixWorld(true);
    body.group.getWorldPosition(this.worldPos);
    body.prevWorldPos.copy(this.worldPos);

    const distFactor = body.data.id === 'sun' ? 3.6 : body.data.id === 'saturn' ? 4.4 : 4.2;
    const viewDist = Math.max(body.data.radius * distFactor, 3.6);
    this.flyToOffset.set(viewDist * 0.78, viewDist * 0.42, viewDist * 0.85);

    if (immediate) {
      this.camera.position.copy(this.worldPos).add(this.flyToOffset);
      this.controls.target.copy(this.worldPos);
      this.isFlying = false;
      this.controls.update();
      return;
    }

    this.flyFromPos.copy(this.camera.position);
    this.flyFromTarget.copy(this.controls.target);
    this.flyStartTime = performance.now() / 1000;
    this.isFlying = true;
  }

  resetOverview(): void {
    this.solarStorm?.releaseCamera();
    this.selectedId = null;
    this.highlightOrbit(null);
    this.bodies.forEach((b) => b.labelEl.classList.remove('active'));
    this.callbacks.onSelectBody(null);

    this.flyFromPos.copy(this.camera.position);
    this.flyFromTarget.copy(this.controls.target);
    this.flyStartTime = performance.now() / 1000;
    this.isFlying = true;
  }

  triggerSolarStorm(): void {
    const earthNode = this.bodies.get('earth');
    if (!earthNode || !earthNode.tiltGroup || !this.solarStorm) return;

    this.isFlying = false;
    this.selectedId = null;
    this.highlightOrbit(null);
    this.bodies.forEach((b) => b.labelEl.classList.remove('active'));
    this.callbacks.onSelectBody(null);

    this.scene.updateMatrixWorld(true);
    earthNode.group.getWorldPosition(this.worldPos);
    this.solarStorm.start(
      this.camera,
      this.controls,
      this.worldPos,
      earthNode.tiltGroup,
      this.context.qualityManager.getTier(),
    );
  }

  triggerBlackHoleCatastrophe(preset: BlackHolePresetId): void {
    if (!this.catastrophe) return;
    this.solarStorm?.cleanup();
    this.isFlying = false;
    this.selectedId = null;
    this.highlightOrbit(null);
    this.bodies.forEach((b) => b.labelEl.classList.remove('active'));
    this.callbacks.onSelectBody(null);

    this.catastrophe.start(preset, this.context.qualityManager.getTier());

    // Wide cinematic framing covering both the inner solar system and outer approach corridor
    this.camera.position.set(28, 140, 275);
    this.controls.target.set(-35, 0, -18);
    this.controls.update();
  }

  setCatastropheTimeScale(scale: number): void {
    this.catastrophe?.setTimeScale(scale);
  }

  setCatastropheCameraMode(mode: CatastropheCameraMode): void {
    this.catastrophe?.setCameraMode(mode);
  }

  resetBlackHoleCatastrophe(): void {
    this.catastrophe?.reset();
    this.syncSunLightingOrigin(0, 0, 0);
    this.setShowOrbits(this.showOrbits);
    this.resetOverview();
  }

  private syncSunLightingOrigin(x: number, y: number, z: number): void {
    if (this.sunLight) {
      this.sunLight.position.set(x, y, z);
    }
    if (this.earthShaderMat) {
      this.earthShaderMat.uniforms.uSunPosition.value.set(x, y, z);
    }
    if (this.earthAtmoMat) {
      this.earthAtmoMat.uniforms.uSunPosition.value.set(x, y, z);
    }
    if (this.saturnRingMat) {
      this.saturnRingMat.uniforms.uSunPosition.value.set(x, y, z);
    }
    this.moonEclipseEntries.forEach((entry) => {
      entry.uEclipseSunPos.value.set(x, y, z);
    });
  }

  setPlaying(playing: boolean): void {
    this.isPlaying = playing;
  }

  setSpeedMultiplier(speed: number): void {
    this.speedMultiplier = speed;
  }

  setShowOrbits(show: boolean): void {
    this.showOrbits = show;
    this.bodies.forEach((b) => {
      if (b.orbitLine) b.orbitLine.visible = show;
    });
  }

  setShowLabels(show: boolean): void {
    this.showLabels = show;
    this.labelsLayer.style.display = show ? 'block' : 'none';
  }

  setShowAsteroids(show: boolean): void {
    this.showAsteroids = show;
    this.asteroidBeltGroup.visible = show;
  }

  override onQualityChange(tier: QualityTier): void {
    const config = this.context.qualityManager.getConfig();
    const maxAniso = Math.min(this.context.engine.getHardwareMaxAnisotropy(), config.anisotropy);
    this.context.assetLoader.updateAnisotropy(maxAniso);
    this.createStarfield(tier === 'eco' ? 0.7 : 1.0);
  }

  update(dt: number, elapsed: number): void {
    if (this.sunShaderMat) {
      this.sunShaderMat.uniforms.uTime.value = elapsed;
    }

    const catastropheActive = Boolean(this.catastrophe?.isActive());

    if (this.isPlaying) {
      const simDelta = dt * this.speedMultiplier;
      this.bodies.forEach((b) => {
        b.mesh.rotation.y += b.data.rotationSpeed * (dt * 60) * this.speedMultiplier;
        if (b.cloudMesh) {
          b.cloudMesh.rotation.y += b.data.rotationSpeed * 1.32 * (dt * 60) * this.speedMultiplier;
        }
        if (!catastropheActive && b.data.distance > 0) {
          b.angle += b.data.orbitSpeed * simDelta * 0.45;
          b.group.position.set(
            Math.cos(b.angle) * b.data.distance,
            0,
            Math.sin(b.angle) * b.data.distance,
          );
        }
      });

      this.asteroidBeltGroup.rotation.y += 0.025 * simDelta;
    }

    if (catastropheActive && this.catastrophe) {
      this.catastrophe.update(this.isPlaying ? dt : 0, elapsed, this.speedMultiplier);
      const sunNode = this.bodies.get('sun');
      if (sunNode) {
        const sp = sunNode.group.position;
        this.syncSunLightingOrigin(sp.x, sp.y, sp.z);
      }
      if (this.catastrophe.getCameraMode() === 'trackBh') {
        this.catastrophe.getBlackHolePosition(this.worldPos);
        this.controls.target.lerp(this.worldPos, 0.08);
      }
    }

    this.scene.updateMatrixWorld(true);

    if (this.solarStorm?.isActive()) {
      const earthNode = this.bodies.get('earth');
      if (earthNode) {
        earthNode.group.getWorldPosition(this.worldPos);
        this.solarStorm.update(dt, elapsed, this.worldPos, earthNode.tiltGroup);
      }
    }

    if (this.saturnRingMat) {
      const saturn = this.bodies.get('saturn');
      if (saturn) {
        saturn.group.getWorldPosition(this.saturnRingMat.uniforms.uSaturnCenter.value);
      }
    }

    this.moonEclipseEntries.forEach((entry) => {
      const parentNode = this.bodies.get(entry.parentId);
      if (parentNode && parentNode.group.visible) {
        parentNode.group.getWorldPosition(entry.uEclipseOccluderPos.value);
        entry.uEclipseOccluderRadius.value = parentNode.data.radius * parentNode.group.scale.x;
      } else {
        entry.uEclipseOccluderRadius.value = 0.0;
      }
    });

    if (this.solarStorm?.isControllingCamera()) {
      // Storm camera guidance owns framing until animation finishes or user drags
    } else if (this.catastrophe?.isActive() && this.catastrophe.getCameraMode() === 'trackBh') {
      // Smooth black hole target tracking handled above
    } else if (this.isFlying) {
      const t = Math.min((performance.now() / 1000 - this.flyStartTime) / this.flyDuration, 1);
      const ease = 1 - Math.pow(1 - t, 3);

      if (this.selectedId && this.bodies.has(this.selectedId)) {
        const targetBody = this.bodies.get(this.selectedId)!;
        targetBody.group.getWorldPosition(this.worldPos);
        const desiredPos = this.tempVec.copy(this.worldPos).add(this.flyToOffset);
        this.camera.position.lerpVectors(this.flyFromPos, desiredPos, ease);
        this.controls.target.lerpVectors(this.flyFromTarget, this.worldPos, ease);
        targetBody.prevWorldPos.copy(this.worldPos);
      } else {
        this.camera.position.lerpVectors(this.flyFromPos, this.overviewPos, ease);
        this.controls.target.lerpVectors(this.flyFromTarget, this.overviewTarget, ease);
      }

      if (t >= 1) this.isFlying = false;
    } else if (this.selectedId && this.bodies.has(this.selectedId)) {
      const targetBody = this.bodies.get(this.selectedId)!;
      targetBody.group.getWorldPosition(this.worldPos);
      this.tempVec.subVectors(this.worldPos, targetBody.prevWorldPos);
      this.camera.position.add(this.tempVec);
      this.controls.target.add(this.tempVec);
      targetBody.prevWorldPos.copy(this.worldPos);
    }

    this.controls.update();
    this.updateLabels();

    const europaNode = this.bodies.get('europa');
    let isNearEuropa = false;
    if (europaNode && europaNode.group.visible && !catastropheActive) {
      europaNode.group.getWorldPosition(this.europaWorldPos);
      const distToEuropa = this.camera.position.distanceTo(this.europaWorldPos);
      isNearEuropa = distToEuropa < 6.4;
    }
    if (isNearEuropa !== this.nearEuropa) {
      this.nearEuropa = isNearEuropa;
      this.callbacks.onEuropaProximityChange?.(isNearEuropa);
    }
  }

  private updateLabels(): void {
    if (!this.showLabels || document.body.classList.contains('pure-mode')) return;

    const halfW = window.innerWidth * 0.5;
    const halfH = window.innerHeight * 0.5;

    this.bodies.forEach((b) => {
      if (!b.group.visible) {
        b.labelEl.style.opacity = '0';
        b.labelEl.style.pointerEvents = 'none';
        return;
      }
      b.group.getWorldPosition(this.labelWorldPos);
      this.labelWorldPos.y += b.data.radius * 1.15;
      this.labelWorldPos.project(this.camera);

      if (this.labelWorldPos.z > 1 || this.labelWorldPos.z < -1) {
        b.labelEl.style.opacity = '0';
        b.labelEl.style.pointerEvents = 'none';
      } else {
        const x = this.labelWorldPos.x * halfW + halfW;
        const y = -this.labelWorldPos.y * halfH + halfH;
        b.labelEl.style.left = `${x}px`;
        b.labelEl.style.top = `${y}px`;
        b.labelEl.style.opacity = '1';
        b.labelEl.style.pointerEvents = 'auto';
      }
    });
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private readonly handleControlStart = (): void => {
    this.isFlying = false;
    this.solarStorm?.releaseCamera();
    if (this.catastrophe?.isActive() && this.catastrophe.getCameraMode() === 'trackBh') {
      this.catastrophe.setCameraMode('overview');
    }
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    const dx = e.clientX - this.downX;
    const dy = e.clientY - this.downY;
    if (Math.hypot(dx, dy) > 6) return;

    this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const hits = this.raycaster.intersectObjects(this.clickTargets, false);
    if (hits.length > 0) {
      const bodyId = hits[0].object.userData.bodyId as string | undefined;
      if (bodyId) this.selectBody(bodyId);
    }
  };

  dispose(): void {
    const domEl = this.context.engine.domElement;
    domEl.removeEventListener('pointerdown', this.handlePointerDown);
    domEl.removeEventListener('pointerup', this.handlePointerUp);

    this.controls.removeEventListener('start', this.handleControlStart);
    this.controls.dispose();

    this.bodies.forEach((b) => b.labelEl.remove());
    this.bodies.clear();
    this.clickTargets.length = 0;
    this.moonEclipseEntries.length = 0;

    if (this.starsPoints) {
      const mat = this.starsPoints.material as THREE.PointsMaterial;
      mat.map?.dispose();
      this.starsPoints = null;
    }

    this.sunShaderMat = null;
    this.earthShaderMat = null;
    this.earthAtmoMat = null;
    this.sunLight = null;
    this.sunGlowSprite = null;
    this.saturnRingMat = null;

    this.solarStorm?.dispose();
    this.solarStorm = null;

    this.catastrophe?.dispose();
    this.catastrophe = null;

    if (this.nearEuropa) {
      this.nearEuropa = false;
      this.callbacks.onEuropaProximityChange?.(false);
    }

    disposeObject3D(this.scene, this.context.assetLoader.getCachedTextures());
  }
}
