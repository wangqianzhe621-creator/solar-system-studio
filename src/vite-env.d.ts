/// <reference types="vite/client" />

declare module '*.glsl?raw' {
  const shaderSource: string;
  export default shaderSource;
}

declare module 'virtual:available-assets' {
  export const AVAILABLE_TEXTURES: readonly string[];
  export const AVAILABLE_MODELS: readonly string[];
}
