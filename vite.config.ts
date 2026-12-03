import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const VIRTUAL_MODULE_ID = 'virtual:available-assets';
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`;

function listFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();
}

function availableAssetsPlugin(): Plugin {
  let rootDir = process.cwd();

  return {
    name: 'available-assets-plugin',
    configResolved(config) {
      rootDir = config.root;
    },
    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_MODULE_ID;
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) return null;
      const texturesDir = path.join(rootDir, 'public', 'textures');
      const modelsDir = path.join(rootDir, 'public', 'models');
      const textures = listFiles(texturesDir).filter((name) =>
        /\.(png|jpe?g|webp|ktx2)$/i.test(name),
      );
      const models = listFiles(modelsDir).filter((name) =>
        /\.(glb|gltf)$/i.test(name),
      );
      return [
        `export const AVAILABLE_TEXTURES = ${JSON.stringify(textures)};`,
        `export const AVAILABLE_MODELS = ${JSON.stringify(models)};`,
      ].join('\n');
    },
    configureServer(server) {
      const texturesDir = path.join(rootDir, 'public', 'textures');
      const modelsDir = path.join(rootDir, 'public', 'models');
      server.watcher.add([texturesDir, modelsDir]);

      const invalidate = (filePath: string) => {
        if (filePath.startsWith(texturesDir) || filePath.startsWith(modelsDir)) {
          const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID);
          if (mod) {
            server.moduleGraph.invalidateModule(mod);
          }
        }
      };

      server.watcher.on('add', invalidate);
      server.watcher.on('unlink', invalidate);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [tailwindcss(), availableAssetsPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
