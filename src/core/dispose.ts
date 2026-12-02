import * as THREE from 'three';

function disposeTextureIfUnprotected(
  candidate: unknown,
  protectedTextures: Set<THREE.Texture> | undefined,
  disposedTextures: Set<THREE.Texture>,
): void {
  if (!(candidate instanceof THREE.Texture)) return;
  if (protectedTextures?.has(candidate) || disposedTextures.has(candidate)) return;
  candidate.dispose();
  disposedTextures.add(candidate);
}

function disposeMaterial(
  material: THREE.Material,
  protectedTextures: Set<THREE.Texture> | undefined,
  disposedMaterials: Set<THREE.Material>,
  disposedTextures: Set<THREE.Texture>,
): void {
  if (disposedMaterials.has(material)) return;
  disposedMaterials.add(material);

  const record = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    disposeTextureIfUnprotected(record[key], protectedTextures, disposedTextures);
  }

  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      if (!uniform) continue;
      if (Array.isArray(uniform.value)) {
        for (const item of uniform.value) {
          disposeTextureIfUnprotected(item, protectedTextures, disposedTextures);
        }
      } else {
        disposeTextureIfUnprotected(uniform.value, protectedTextures, disposedTextures);
      }
    }
  }

  material.dispose();
}

/**
 * Recursively disposes geometries, materials, and non-cached textures inside an Object3D subtree.
 */
export function disposeObject3D(
  root: THREE.Object3D,
  protectedTextures?: Set<THREE.Texture>,
): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();
  const disposedTextures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const withGeo = obj as THREE.Object3D & { geometry?: THREE.BufferGeometry };
    if (withGeo.geometry && !disposedGeometries.has(withGeo.geometry)) {
      withGeo.geometry.dispose();
      disposedGeometries.add(withGeo.geometry);
    }

    const withMat = obj as THREE.Object3D & { material?: THREE.Material | THREE.Material[] };
    if (withMat.material) {
      if (Array.isArray(withMat.material)) {
        for (const mat of withMat.material) {
          disposeMaterial(mat, protectedTextures, disposedMaterials, disposedTextures);
        }
      } else {
        disposeMaterial(withMat.material, protectedTextures, disposedMaterials, disposedTextures);
      }
    }
  });

  root.clear();
}
