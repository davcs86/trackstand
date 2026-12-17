import { tileUrlFrom } from '../ride/map.js';

/**
 * The tile template the pages hand to the map, or '' when maps are off. `MAP_TILE_URL` is the manifest setting
 * map_tile_url; it is read from the process environment because src/env.ts (generated) declares only the kit's own.
 */
export const mapTileUrl = (): string => tileUrlFrom(process.env.MAP_TILE_URL);
