/** Native World3D presentation. The caller owns the scene, textures and Koota world. @module */
import type Phaser from 'phaser';
import type { World } from 'koota';
import { createGameboardCoordinateSystem, type GameboardCoordinateSystemOptions, type HexGeometry } from '../coordinates';
import type { GameboardPlan, GameboardPlacementSpec, GameboardTileSpec } from '../gameboard';
import { readGameboardPlacements, readGameboardTiles } from '../koota';

/** A texture already loaded into the host scene, and its optional tint. */
export interface PhaserHexMaterial {
  texture?: string;
  frame?: string | number;
  tint?: number;
}
/** Top and side surfaces share geometry but may use distinct textures and tints. */
export interface PhaserHexTileStyle {
  top?: PhaserHexMaterial;
  side?: PhaserHexMaterial;
}
/** Native mesh or camera-facing billboard presentation selected by the host. */
export type PhaserHexPlacementStyle = PhaserHexMaterial & (
  | { type: 'mesh'; geometry: Phaser.GameObjects.Geometry3D | string }
  | { type: 'billboard'; texture: string; width: number; height: number; upright?: boolean }
);
/** Source geometry for all placements, or a per-record resolver for mixed-source boards. */
export type PhaserHexPlacementGeometry = Partial<HexGeometry> |
  ((placement: GameboardPlacementSpec) => Partial<HexGeometry> | undefined);
/** Adapter geometry and resolution policy. All artwork remains host-owned. */
export interface PhaserHexBoardOptions extends GameboardCoordinateSystemOptions {
  /** Positive depth below the zero-elevation surface. Defaults to one elevation step. */
  baseDepth?: number;
  /** Geometry used to resolve placement.position. Defaults to the library's gameplay geometry. */
  placementGeometry?: PhaserHexPlacementGeometry;
  /** Return null to hide a tile. Omission renders untextured white surfaces. */
  tile?: (tile: GameboardTileSpec) => PhaserHexTileStyle | null;
  /** Return null to skip a placement. Omission skips all placements. */
  placement?: (placement: GameboardPlacementSpec) => PhaserHexPlacementStyle | null;
}
/** Tile surfaces are tested exactly; placements use native World3D bounds. */
export interface PhaserHexHit {
  kind: 'tile' | 'placement';
  tileKey: string;
  placementId?: string;
  distance: number;
  x: number;
  y: number;
  z: number;
}
/** Minimal native surface, assignable directly from Phaser.GameObjects.World3D. */
export type PhaserHexWorld = Pick<Phaser.GameObjects.World3D,
  'camera' | 'createGeometry' | 'addMesh' | 'addBillboard' | 'getPointerRay' | 'raycast'>;
type Ray = Phaser.Types.GameObjects.World3D.Ray3D;
type Mesh = Phaser.GameObjects.Mesh3D;
/** Renderable projection of a saved plan or the caller's current Koota state. */
export type PhaserHexBoardSnapshot = Pick<GameboardPlan, 'tiles' | 'placements'>;
type Upsert = (key: string, identity: unknown, create: () => Mesh, data: Omit<Record3D, 'mesh' | 'identity'>) => Mesh;
type Record3D = { mesh: Mesh; identity: unknown; kind: 'tile' | 'placement'; tileKey: string; placementId?: string };
let nextBoard = 0;

/**
 * Requires the Koota peer at import time, including saved-plan rendering.
 * Reconciles presentation without creating an ECS. Call syncWorld after gameplay systems,
 * or sync with a serializable plan. dispose releases only this adapter's meshes and
 * custom geometry; caller textures, world geometry and Koota entities remain owned by the host.
 */
export function createPhaserHexBoard(world: PhaserHexWorld, options: PhaserHexBoardOptions = {}) {
  const coordinates = createGameboardCoordinateSystem(options);
  const sourceGeometry = options.placementGeometry;
  const placementCoordinates = createGameboardCoordinateSystem({
    geometry: typeof sourceGeometry === 'function' ? undefined : sourceGeometry,
  });
  const { width, depth, elevationStep } = coordinates.geometry;
  const baseDepth = options.baseDepth ?? elevationStep;
  if (![width, depth, elevationStep, baseDepth].every(value => Number.isFinite(value) && value > 0)) {
    throw new RangeError('Hex dimensions, elevationStep and baseDepth must be positive finite numbers');
  }
  const prefix = `declarative-hex-worlds:${nextBoard++}:`;
  const corners = Array.from({ length: 6 }, (_, i) => {
    const angle = (i * Math.PI) / 3;
    return { x: Math.sin(angle) * width / Math.sqrt(3), z: Math.cos(angle) * depth / 2 };
  });
  const topVertices = [0, 0, 0, ...corners.flatMap(p => [p.x, 0, p.z])];
  const topUV = [0.5, 0.5, ...corners.flatMap(p => [p.x / width + 0.5, p.z / depth + 0.5])];
  const topIndices: number[] = [];
  const sideVertices: number[] = [];
  const sideUV: number[] = [];
  const sideIndices: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = corners[i] as { x: number; z: number };
    const b = corners[(i + 1) % 6] as { x: number; z: number };
    topIndices.push(0, i + 1, (i + 1) % 6 + 1);
    const p = a;
    const q = b;
    sideVertices.push(p.x, 0, p.z, p.x, -1, p.z, q.x, -1, q.z, q.x, 0, q.z);
    sideUV.push(0, 0, 0, 1, 1, 1, 1, 0);
    const n = i * 4;
    sideIndices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const topGeometry = world.createGeometry(`${prefix}top`, topVertices, topUV, topIndices);
  const sideGeometry = world.createGeometry(`${prefix}side`, sideVertices, sideUV, sideIndices);
  const records = new Map<string, Record3D>();
  let tiles: readonly GameboardTileSpec[] = [];
  let disposed = false;
  const material = (mesh: Mesh, style: PhaserHexMaterial) => {
    mesh.setTexture(style.texture ?? '__WHITE', style.frame);
    mesh.setTint(style.tint ?? 0xffffff);
  };
  const ensureAlive = () => {
    if (disposed) throw new Error('Phaser hex board has been disposed');
  };
  const syncTiles = (boardTiles: readonly GameboardTileSpec[], upsert: Upsert) => {
    const shown: GameboardTileSpec[] = [];
    for (const tile of boardTiles) {
      const style = options.tile ? options.tile(tile) : {};
      ensureAlive();
      if (style === null) continue;
      shown.push({ ...tile, coordinates: { ...tile.coordinates } });
      const position = coordinates.toWorld(tile.coordinates, tile.elevation);
      for (const surface of ['top', 'side'] as const) {
        const geometry = surface === 'top' ? topGeometry : sideGeometry;
        const mesh = upsert(`tile:${tile.key}:${surface}`, geometry,
          () => world.addMesh(0, 0, 0, geometry), { kind: 'tile', tileKey: tile.key });
        mesh.setPosition(position.x, position.y, position.z);
        mesh.setScale(1, surface === 'side' ? baseDepth + Math.max(0, position.y) : 1, 1);
        material(mesh, style[surface] ?? {});
      }
    }
    return shown;
  };
  const syncPlacements = (placements: readonly GameboardPlacementSpec[], upsert: Upsert) => {
    for (const placement of placements) {
      const style = options.placement?.(placement);
      ensureAlive();
      if (!style) continue;
      const sourceCoordinates = typeof sourceGeometry === 'function'
        ? createGameboardCoordinateSystem({ geometry: sourceGeometry(placement) }) : placementCoordinates;
      ensureAlive();
      const identity = style.type === 'mesh' ? style.geometry : 'billboard';
      const mesh = upsert(`placement:${style.type}:${placement.id}`, identity,
        () => style.type === 'mesh' ? world.addMesh(0, 0, 0, style.geometry)
          : world.addBillboard(0, 0, 0, style.texture, style.frame),
        { kind: 'placement', tileKey: placement.tileKey, placementId: placement.id });
      const elevation = placement.elevation + placement.elevationOffset;
      const source = sourceCoordinates.toWorld(placement.coordinates, elevation);
      const target = coordinates.toWorld(placement.coordinates, elevation);
      mesh.setPosition(target.x + (placement.position.x - source.x),
        target.y + (placement.position.y - source.y), target.z + (placement.position.z - source.z));
      mesh.setScale(placement.scale);
      if (style.type === 'billboard') {
        const billboard = mesh as Phaser.GameObjects.Billboard3D;
        billboard.setSize(style.width, style.height);
        billboard.setUpright(style.upright ?? true);
        billboard.setRotation(0);
      } else {
        mesh.setRotation(0, placement.rotationRadians, 0);
      }
      material(mesh, style);
    }
  };
  return {
    /** Shared geometry and conversions used by both rendering and picking. */
    coordinates,
    /** Native objects currently owned by this adapter, returned as a snapshot. */
    get meshes(): readonly Mesh[] { return [...records.values()].map(record => record.mesh); },
    /** Reconcile plan snapshots. Mesh identity is retained across transforms and material changes. */
    sync(board: PhaserHexBoardSnapshot): void {
      ensureAlive();
      const retained = new Set<string>();
      const upsert = (key: string, identity: unknown, create: () => Mesh, data: Omit<Record3D, 'mesh' | 'identity'>) => {
        retained.add(key);
        let record = records.get(key);
        if (record && record.identity !== identity) {
          record.mesh.destroy();
          records.delete(key);
          record = undefined;
        }
        if (!record) {
          record = { mesh: create(), identity, ...data };
          records.set(key, record);
        }
        Object.assign(record, data);
        return record.mesh;
      };
      tiles = syncTiles(board.tiles, upsert);
      syncPlacements(board.placements, upsert);
      for (const [key, record] of records) {
        if (!retained.has(key)) { record.mesh.destroy(); records.delete(key); }
      }
    },
    /** Read the caller's existing world after its gameplay systems have run. */
    syncWorld(kootaWorld: World): void {
      this.sync({ tiles: readGameboardTiles(kootaWorld), placements: readGameboardPlacements(kootaWorld) });
    },
    /** Exact hex top picking combined with the host's native placement bounds raycast. */
    pickRay(ray: Ray, maxDistance = Infinity): PhaserHexHit | null {
      ensureAlive();
      let hit: PhaserHexHit | null = null;
      const length = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
      if (length === 0 || maxDistance < 0) return null;
      for (const tile of tiles) {
        const center = coordinates.toWorld(tile.coordinates, tile.elevation);
        const t = (center.y - ray.origin.y) / ray.direction.y;
        if (!Number.isFinite(t) || t < 0 || t * length > maxDistance) continue;
        const x = ray.origin.x + ray.direction.x * t;
        const z = ray.origin.z + ray.direction.z * t;
        const px = Math.abs(x - center.x) / width;
        const pz = Math.abs(z - center.z) / depth;
        const inside = px <= 0.5 && pz <= 0.5 - px / 2;
        if (inside && (!hit || t * length < hit.distance)) {
          hit = { kind: 'tile', tileKey: tile.key, distance: t * length, x, y: center.y, z };
        }
      }
      const placements = [...records.values()].filter(record => record.kind === 'placement');
      const native = world.raycast(ray, hit ? hit.distance : maxDistance, placements.map(record => record.mesh));
      if (native) {
        const record = placements.find(record => record.mesh === native.mesh);
        if (record) hit = { kind: 'placement', tileKey: record.tileKey, placementId: record.placementId,
          distance: native.distance, x: native.x, y: native.y, z: native.z };
      }
      return hit;
    },
    /** Pointer conversion respects World3D transforms and the host scene camera. */
    pickPointer(pointer: Phaser.Input.Pointer, camera?: Phaser.Cameras.Scene2D.Camera, maxDistance?: number): PhaserHexHit | null {
      ensureAlive();
      world.camera.update();
      return this.pickRay(world.getPointerRay(pointer, camera), maxDistance);
    },
    /** Idempotent teardown; no caller textures, entities or unrelated geometry are destroyed. */
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const record of records.values()) record.mesh.destroy();
      records.clear();
      tiles = [];
      topGeometry.destroy();
      sideGeometry.destroy();
      // Phaser 4.3 exposes its cache in source but omits this private field from its declarations.
      const cache = (world as unknown as { geometries: Record<string, unknown> | null }).geometries;
      if (cache) { delete cache[`${prefix}top`]; delete cache[`${prefix}side`]; }
    },
  };
}
/** Controller returned by createPhaserHexBoard; no additional simulation state is allocated. */
export type PhaserHexBoard = ReturnType<typeof createPhaserHexBoard>;
