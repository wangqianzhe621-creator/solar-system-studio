# Planetary Textures Attribution

The 2K equirectangular planetary textures in this directory are sourced from **Solar System Scope** (archived on Wikimedia Commons) under the **Creative Commons Attribution 4.0 International (CC BY 4.0)** license:

- Source: [Solar System Scope Textures](https://www.solarsystemscope.com/textures/)
- License: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Credits: Solar System Scope / INOVE (derived from NASA elevation and imagery data).

## Upgrading to 4K / 8K Textures

`src/core/AssetLoader.ts` automatically scans available files in `public/textures/` via Vite's `virtual:available-assets` plugin and prefers 4K textures over 2K textures when present. You can drop any of the following higher-resolution files into `public/textures/` without editing code:

- `sun_4k.jpg` (fallback: `sun_2k.jpg`)
- `mercury_4k.jpg` (fallback: `mercury_2k.jpg`)
- `venus_atmosphere_4k.jpg` (fallback: `venus_atmosphere_2k.jpg`)
- `earth_day_4k.jpg` (fallback: `earth_day_2k.jpg`)
- `earth_night_4k.jpg` (fallback: `earth_night_2k.jpg`)
- `earth_clouds_4k.jpg` (fallback: `earth_clouds_2k.jpg`)
- `earth_normal_4k.jpg` (fallback: `earth_normal_2k.jpg`)
- `earth_specular_4k.jpg` (fallback: `earth_specular_2k.jpg`)
- `moon_4k.jpg` (fallback: `moon_2k.jpg`)
- `mars_4k.jpg` (fallback: `mars_2k.jpg`)
- `mars_normal_4k.jpg` (optional normal map)
- `jupiter_4k.jpg` (fallback: `jupiter_2k.jpg`)
- `europa_4k.jpg` (fallback: `europa_2k.jpg` — NASA/JPL/USGS Galileo SSI & Voyager 1/2 cylindrical global mosaic, color-balanced by Björn Jónsson)
- `saturn_4k.jpg` (fallback: `saturn_2k.jpg`)
- `saturn_ring_alpha.png`
- `uranus_4k.jpg` (fallback: `uranus_2k.jpg`)
- `neptune_4k.jpg` (fallback: `neptune_2k.jpg`)
- `stars_milky_way_4k.jpg` (fallback: `stars_milky_way_2k.jpg`)

If any texture file is absent, `AssetLoader` automatically falls back to deterministic procedural 3D noise Canvas textures so the app works offline with zero 404 console errors.
