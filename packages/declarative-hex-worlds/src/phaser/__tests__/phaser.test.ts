import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { createGameboardBuilder, type GameboardPlacementSpec } from '../../gameboard';
import { createGameboardWorld, updateGameboardPlacement, spawnGameboardPlacement, moveGameboardPlacement } from '../../koota';
import { createPhaserHexBoard, type PhaserHexPlacementStyle, type PhaserHexWorld, type PhaserHexBoard } from '../phaser';

// Load native geometry without booting Phaser's browser entrypoint.
const require = createRequire(import.meta.url);
const Geometry3D = require(resolve(dirname(require.resolve('phaser')), '../src/gameobjects/world3d/Geometry3D.js')) as typeof Phaser.GameObjects.Geometry3D;
const Mesh3D = require(resolve(dirname(require.resolve('phaser')), '../src/gameobjects/world3d/Mesh3D.js')) as typeof Phaser.GameObjects.Mesh3D;
const Camera3D = require(resolve(dirname(require.resolve('phaser')), '../src/gameobjects/world3d/Camera3D.js')) as typeof Phaser.GameObjects.Camera3D;
function at<T>(values: readonly T[], index = 0): T { return values[index] as T; }
function host() {
  const geometries: Record<string, Phaser.GameObjects.Geometry3D> = {};
  const created: { setPosition: ReturnType<typeof vi.fn>; setScale: ReturnType<typeof vi.fn>; setRotation: ReturnType<typeof vi.fn>; setSize: ReturnType<typeof vi.fn>; setUpright: ReturnType<typeof vi.fn>; setTexture: ReturnType<typeof vi.fn>; setTint: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
  function mesh() {
    const result = {
      setPosition: vi.fn().mockReturnThis(), setScale: vi.fn().mockReturnThis(),
      setRotation: vi.fn().mockReturnThis(), setSize: vi.fn().mockReturnThis(),
      setUpright: vi.fn().mockReturnThis(), setTexture: vi.fn().mockReturnThis(),
      setTint: vi.fn().mockReturnThis(), destroy: vi.fn(),
    };
    created.push(result);
    return result;
  }
  const world = {
    geometries,
    camera: { update: vi.fn() },
    createGeometry: vi.fn((key, vertices, uvs, indices) => {
      const geometry = new Geometry3D(vertices, uvs, indices);
      vi.spyOn(geometry, 'destroy');
      geometries[key] = geometry;
      return geometry;
    }),
    addMesh: vi.fn(mesh), addBillboard: vi.fn(mesh),
    raycast: vi.fn().mockReturnValue(null),
    getPointerRay: vi.fn().mockReturnValue(ray(0, 10, 0)),
  };
  return { world, created, native: world as unknown as PhaserHexWorld };
}
function plan() {
  return createGameboardBuilder({ seed: 'phaser', shape: { kind: 'rectangle', width: 2, height: 1 } }).build();
}
function ray(x: number, y: number, z: number, dx = 0, dy = -1, dz = 0) {
  return { origin: { x, y, z }, direction: { x: dx, y: dy, z: dz } } as Phaser.Types.GameObjects.World3D.Ray3D;
}
function placement(): GameboardPlacementSpec {
  return { ...at(plan().placements), id: 'unit', tileKey: '0,0', kind: 'prop', layer: 'feature', position: { x: 3, y: 0.72, z: 2 }, scale: 2, rotationRadians: 1 };
}

describe('native Phaser World3D board', () => {
  it('shares two native geometries with correct top winding, dimensions, elevation and materials', () => {
    const { world, native, created } = host();
    const board = createPhaserHexBoard(native, { geometry: { elevationStep: 0.32 },
      tile: () => ({ top: { texture: 'grass', frame: 'top', tint: 0x123456 }, side: { tint: 0x654321 } }) });
    const data = plan();
    at(data.tiles, 0).elevation = 2;
    board.sync(data);
    expect(world.createGeometry).toHaveBeenCalledTimes(2);
    expect(world.addMesh).toHaveBeenCalledTimes(4);
    const [top, side] = world.createGeometry.mock.results.map(result => result.value as Phaser.GameObjects.Geometry3D);
    expect(top?.vertexCount).toBe(7);
    expect(top?.indexCount).toBe(18);
    expect(side?.indexCount).toBe(36);
    const vertices = at(world.createGeometry.mock.calls, 0)[1] as number[];
    const indices = at(world.createGeometry.mock.calls, 0)[3] as number[];
    for (let i = 0; i < indices.length; i += 3) {
      const a = at(indices, i + 1) * 3;
      const b = at(indices, i + 2) * 3;
      expect(at(vertices, a + 2) * at(vertices, b) - at(vertices, a) * at(vertices, b + 2)).toBeGreaterThan(0);
    }
    expect(at(created, 0).setPosition).toHaveBeenCalledWith(0, 0.64, 0);
    expect(at(created, 1).setScale).toHaveBeenCalledWith(1, 0.96, 1);
    expect(at(created, 0).setTexture).toHaveBeenCalledWith('grass', 'top');
    expect(at(created, 1).setTint).toHaveBeenCalledWith(0x654321);
    board.sync(data);
    expect(world.addMesh).toHaveBeenCalledTimes(4);
    expect(board.meshes).toHaveLength(4);
    board.dispose(); board.dispose();
    expect(top?.destroy).toHaveBeenCalledTimes(1);
    expect(side?.destroy).toHaveBeenCalledTimes(1);
    expect(Object.keys(world.geometries)).toEqual([]);
    expect(created.every(mesh => mesh.destroy.mock.calls.length === 1)).toBe(true);
    expect(() => board.sync(data)).toThrow('disposed');
    expect(() => board.pickRay(ray(0, 1, 0))).toThrow('disposed');
  });

  it('reads existing Koota placement changes and replaces only changed presentation kinds', () => {
    const { native, created, world } = host();
    let style: PhaserHexPlacementStyle | null = { type: 'mesh', geometry: 'box', texture: 'stone' };
    const board = createPhaserHexBoard(native, { baseDepth: 0.2, tile: () => null,
      placement: p => p.id === 'unit' ? style : null });
    const data = plan(); data.placements = [placement()];
    const koota = createGameboardWorld(data);
    board.syncWorld(koota);
    expect(at(created, 0).setPosition).toHaveBeenCalledWith(3, 0.72, 2);
    expect(at(created, 0).setRotation).toHaveBeenCalledWith(0, 1, 0);
    expect(at(created, 0).setScale).toHaveBeenCalledWith(2);
    updateGameboardPlacement(koota, 'unit', { positionOffset: { x: 4, y: 1, z: 5 } });
    board.syncWorld(koota);
    expect(at(created, 0).setPosition).toHaveBeenLastCalledWith(4, 1, 5);
    style = { type: 'billboard', texture: 'unit', width: 0.5, height: 1 };
    board.syncWorld(koota);
    expect(at(created, 0).destroy).toHaveBeenCalledOnce();
    expect(world.addBillboard).toHaveBeenCalledOnce();
    expect(at(created, 1).setUpright).toHaveBeenCalledWith(true);
    expect(at(created, 1).setSize).toHaveBeenCalledWith(0.5, 1);
    style = { ...style, upright: false };
    board.syncWorld(koota);
    expect(at(created, 1).setUpright).toHaveBeenLastCalledWith(false);
    style = { type: 'mesh', geometry: 'sphere' };
    board.syncWorld(koota);
    style = { type: 'mesh', geometry: 'box' };
    board.syncWorld(koota);
    style = null;
    board.syncWorld(koota);
    expect(board.meshes).toEqual([]);
    board.dispose();
  });

  it('picks exact elevated hex tops, rejecting bounding-box corners and invalid rays', () => {
    const { native } = host();
    const board = createPhaserHexBoard(native);
    const data = plan(); at(data.tiles, 0).elevation = 2;
    board.sync(data);
    expect(board.pickRay(ray(0, 10, 0))).toMatchObject({ kind: 'tile', tileKey: '0,0', y: 2, distance: 8 });
    at(data.tiles).elevation = 5;
    expect(board.pickRay(ray(0, 10, 0))).toMatchObject({ y: 2, distance: 8 });
    at(data.tiles).elevation = 2;
    expect(board.pickRay(ray(0, 10, 0), 7)).toBeNull();
    expect(board.pickRay(ray(0, 10, 0, 0, -2))).toMatchObject({ distance: 8 });
    expect(board.pickRay(ray(0.99, 10, 1.1))).toBeNull();
    expect(board.pickRay(ray(100, 10, 0))).toBeNull();
    expect(board.pickRay(ray(0, 10, 0, 0, 0))).toBeNull();
    expect(board.pickRay(ray(0, 10, 0), -1)).toBeNull();
    expect(board.pickRay(ray(0, 10, 0, 1, 0))).toBeNull();
    expect(board.pickRay(ray(0, -10, 0))).toBeNull();
    expect(board.pickRay(ray(0, 10, 0, 0.2, -1))).toMatchObject({ tileKey: '1,0' });
    board.sync({ tiles: [{ ...at(data.tiles), elevation: 0 }, { ...at(data.tiles, 1), coordinates: { q: 0, r: 0 }, elevation: 3 }], placements: [] });
    expect(board.pickRay(ray(0, 10, 0))).toMatchObject({ tileKey: '1,0', y: 3 });
    board.sync({ tiles: [], placements: [] });
    expect(board.meshes).toEqual([]);
    expect(board.pickRay(ray(0, 10, 0))).toBeNull();
    board.dispose();
  });

  it('combines pointer rays with native placement bounds and keeps host resources', () => {
    const { native, world, created } = host();
    const board = createPhaserHexBoard(native, { placement: () => ({ type: 'mesh', geometry: 'box' }) });
    board.sync({ tiles: [at(plan().tiles)], placements: [placement()] });
    const hit = { mesh: created[2], distance: 3, x: 0, y: 7, z: 0 };
    world.raycast.mockReturnValue(hit);
    expect(board.pickPointer({} as Phaser.Input.Pointer)).toEqual({ kind: 'placement', tileKey: '0,0', placementId: 'unit', distance: 3, x: 0, y: 7, z: 0 });
    expect(world.raycast).toHaveBeenCalledWith(expect.anything(), 10, [created[2]]);
    world.raycast.mockReturnValue({ ...hit, mesh: {} });
    expect(board.pickRay(ray(0, 10, 0))).toMatchObject({ kind: 'tile', tileKey: '0,0' });
    world.raycast.mockReturnValue(hit);
    board.sync({ tiles: [], placements: [placement()] });
    board.pickRay(ray(0, 10, 0), 20);
    expect(world.raycast).toHaveBeenLastCalledWith(expect.anything(), 20, [created[2]]);
    // Scene teardown may have released Phaser's private geometry cache already.
    (world as unknown as { geometries: null }).geometries = null;
    board.dispose();
  });

  it('updates the real native camera before pointer rays, retaining the scene camera', () => {
    const { native, world } = host();
    const camera = new Camera3D({ width: 100, height: 100 } as Phaser.GameObjects.World3D);
    camera.setPosition(0, 10, 0).setRotation(-Math.PI / 2, 0, 0).update();
    Object.assign(world, { camera });
    world.getPointerRay.mockImplementation(() => camera.getRay(50, 50));
    const board = createPhaserHexBoard(native);
    board.sync({ tiles: [at(plan().tiles)], placements: [] });
    const pointer = {} as Phaser.Input.Pointer;
    const sceneCamera = {} as Phaser.Cameras.Scene2D.Camera;
    expect(board.pickPointer(pointer, sceneCamera)).toMatchObject({ kind: 'tile', tileKey: '0,0' });
    expect(world.getPointerRay).toHaveBeenLastCalledWith(pointer, sceneCamera);
    // No intervening render: getRay would still point down without camera.update().
    camera.setRotation(0, 0, 0);
    expect(board.pickPointer(pointer, sceneCamera)).toBeNull();
    board.dispose();
    expect(() => board.pickPointer(pointer)).toThrow('disposed');
  });

  it('reprojects public Koota spawns and moves into custom geometry while retaining authored offsets', () => {
    const { native, created } = host();
    const data = createGameboardBuilder({ seed: 'elevation', shape: { kind: 'rectangle', width: 2, height: 3 } }).build();
    for (const tile of data.tiles) tile.elevation = 1;
    const koota = createGameboardWorld(data);
    spawnGameboardPlacement(koota, { id: 'scout', at: { q: 0, r: 2 }, kind: 'unit', assetId: 'scout' });
    const board = createPhaserHexBoard(native, { geometry: { elevationStep: 0.32 }, tile: () => null,
      placement: p => p.id === 'scout' ? { type: 'mesh', geometry: 'box' } : null });
    board.syncWorld(koota);
    expect(at(created).setPosition).toHaveBeenLastCalledWith(2, 0.32, 3.4641);
    moveGameboardPlacement(koota, 'scout', { q: 1, r: 0 });
    board.syncWorld(koota);
    expect(at(created).setPosition).toHaveBeenLastCalledWith(2, 0.32, 0);
    updateGameboardPlacement(koota, 'scout', { positionOffset: { x: 0.2, y: 0.1, z: -0.3 }, elevationOffset: 0.5 });
    moveGameboardPlacement(koota, 'scout', { q: 0, r: 2 });
    board.syncWorld(koota);
    const position = at(at(created).setPosition.mock.calls, at(created).setPosition.mock.calls.length - 1);
    expect(position[0]).toBeCloseTo(2.2);
    expect(position[1]).toBeCloseTo(0.58);
    expect(position[2]).toBeCloseTo(3.1641);
    board.dispose();
    const custom = createPhaserHexBoard(native, { geometry: { width: 4, depth: 6, elevationStep: 0.32 },
      placementGeometry: { width: 2, depth: 3, elevationStep: 0.5 }, tile: () => null,
      placement: () => ({ type: 'mesh', geometry: 'billboard' }) });
    const authored = placement();
    authored.coordinates = { q: 1, r: 0 }; authored.elevation = 2; authored.elevationOffset = 0;
    authored.position = { x: 2.2, y: 1.1, z: 0.3 };
    custom.sync({ tiles: [], placements: [authored] });
    const result = at(created, created.length - 1).setPosition.mock.calls[0] as number[];
    expect(result[0]).toBeCloseTo(4.2); expect(result[1]).toBeCloseTo(0.74); expect(result[2]).toBeCloseTo(0.3);
    custom.dispose();
  });

  it('renders custom saved placements and default Koota spawns in one world', () => {
    const { native, world, created } = host();
    const geometry = { width: 4, depth: 6, elevationStep: 0.32 };
    const data = plan();
    for (const tile of data.tiles) tile.elevation = 1;
    const custom = placement();
    Object.assign(custom, { id: 'custom', coordinates: { q: 1, r: 0 }, tileKey: '1,0', elevation: 1,
      position: { x: 4.2, y: 0.42, z: 0.3 } });
    data.placements = [custom];
    const koota = createGameboardWorld(data);
    spawnGameboardPlacement(koota, { id: 'scout', at: { q: 0, r: 0 }, kind: 'unit', assetId: 'scout' });
    const board = createPhaserHexBoard(native, { geometry, tile: () => null,
      placementGeometry: p => p.id === 'custom' ? geometry : undefined,
      placement: p => ({ type: 'mesh', geometry: p.id }) });
    board.syncWorld(koota);
    const customIndex = world.addMesh.mock.calls.findIndex(call => (call as unknown[])[3] === 'custom');
    const scoutIndex = world.addMesh.mock.calls.findIndex(call => (call as unknown[])[3] === 'scout');
    expect(at(created, customIndex).setPosition).toHaveBeenLastCalledWith(4.2, 0.42, 0.3);
    expect(at(created, scoutIndex).setPosition).toHaveBeenLastCalledWith(0, 0.32, 0);
    moveGameboardPlacement(koota, 'scout', { q: 1, r: 0 });
    board.syncWorld(koota);
    expect(at(created, scoutIndex).setPosition).toHaveBeenLastCalledWith(4, 0.32, 0);
    expect(at(created, customIndex).setPosition).toHaveBeenLastCalledWith(4.2, 0.42, 0.3);
    board.dispose();
  });

  it.each(['tile', 'placement', 'geometry'] as const)('aborts sync when the %s resolver disposes the board', resolver => {
    const { native, world, created } = host();
    let board: PhaserHexBoard;
    board = createPhaserHexBoard(native, {
      tile: () => { if (resolver === 'tile') board.dispose(); return {}; },
      placement: () => {
        if (resolver === 'placement') board.dispose();
        return { type: 'billboard', texture: 'unit', width: 1, height: 1 };
      },
      placementGeometry: () => { if (resolver === 'geometry') board.dispose(); return undefined; },
    });
    expect(() => board.sync({ tiles: [at(plan().tiles)], placements: [placement()] })).toThrow('disposed');
    expect(board.meshes).toEqual([]);
    expect(world.addBillboard).not.toHaveBeenCalled();
    expect(created.every(mesh => mesh.destroy.mock.calls.length === 1)).toBe(true);
    board.dispose();
    for (const result of world.createGeometry.mock.results) expect(result.value.destroy).toHaveBeenCalledOnce();
  });

  it('closes the lifecycle before mesh destruction can reenter disposal', () => {
    const { native, created } = host();
    const board = createPhaserHexBoard(native);
    board.sync(plan());
    at(created).destroy.mockImplementation(() => board.dispose());
    expect(() => board.dispose()).not.toThrow();
    expect(created.every(mesh => mesh.destroy.mock.calls.length === 1)).toBe(true);
  });

  it('applies transforms to real native Mesh3D and releases it before geometry', () => {
    const { world } = host();
    const frame = { source: {}, u0: 0, v0: 0, u1: 1, v1: 1 };
    const nativeWorld = {
      ...world, dirtyMeshes: [], remove: vi.fn(),
      scene: { sys: { textures: { get: vi.fn(() => ({ get: () => frame })) } } },
      addMesh: (_x: number, _y: number, _z: number, geometry: Phaser.GameObjects.Geometry3D) =>
        new Mesh3D(nativeWorld as unknown as Phaser.GameObjects.World3D, geometry),
    };
    const board = createPhaserHexBoard(nativeWorld as unknown as PhaserHexWorld, { geometry: { elevationStep: 0.32 } });
    const data = plan(); at(data.tiles).elevation = 2;
    board.sync(data);
    const top = at(board.meshes);
    expect(top).toBeInstanceOf(Mesh3D);
    expect(top.y).toBe(0.64);
    expect(top.intersectRay(0, 10, 0, 0, -1, 0)).toBeCloseTo(9.36, 1);
    board.dispose();
    expect(nativeWorld.remove).toHaveBeenCalledTimes(4);
    expect(top.world).toBeNull();
    expect(top.geometry).toBeNull();
  });

  it('renders default material without placements and rejects invalid geometry', () => {
    const { native, created } = host();
    const board = createPhaserHexBoard(native);
    const data = plan(); at(data.tiles, 0).elevation = -1;
    board.sync(data);
    expect(at(created, 0).setTexture).toHaveBeenCalledWith('__WHITE', undefined);
    expect(at(created, 0).setTint).toHaveBeenCalledWith(0xffffff);
    expect(at(created, 1).setScale).toHaveBeenCalledWith(1, 1, 1);
    board.dispose();
    expect(() => createPhaserHexBoard(native, { baseDepth: 0 })).toThrow(RangeError);
    expect(() => createPhaserHexBoard(native, { geometry: { width: Number.NaN } })).toThrow(RangeError);
  });
});
