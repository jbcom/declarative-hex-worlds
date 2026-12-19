---
title: Phaser World3D
description: Present declarative hex tiles and live Koota placements using native Phaser World3D meshes and billboards.
---

# Phaser World3D

`declarative-hex-worlds/phaser` presents board tiles and live Koota placements in
Phaser 4.3 World3D. Supply an existing World3D and call `syncWorld(world)` after
running gameplay systems. The adapter reads that same Koota world; it creates no
entities or simulation state. `sync(plan)` accepts saved board data directly.

Install Phaser 4.x (at least 4.3.0) and Koota 0.6.x (at least 0.6.6) for this binding. It imports Koota's
runtime readers eagerly, so Koota is required even for `sync(plan)`. Both are
optional package peers because other entrypoints can omit them; `./core` remains
the tier for consumers that need no Koota runtime.

`createPhaserHexBoard(world3d, options)` accepts the same `geometry` dimensions
as `createGameboardCoordinateSystem`, including `elevationStep`. Placement positions are reprojected from the library
default geometry, which the Koota spawn and move helpers use. When saved placements
were resolved using custom geometry, pass that geometry as `placementGeometry`.
For a board containing placements from different sources, supply
`placementGeometry(placement)` and return each record's source geometry; return
`undefined` for the library default. The host must keep this selection current
when records are re-resolved. Koota spawn and move helpers use default geometry;
normalize custom saved positions into that geometry before using those helpers
when they must infer authored offsets from existing position records. Tile tops
sit at `tile.elevation * elevationStep`. Sides extend to `baseDepth` below the
zero-elevation surface; negative elevations retain that thickness below their
own surface. The default base depth is one elevation step.

The `tile(tile)` resolver returns `{ top, side }`, with separate `texture`,
`frame` and `tint` fields on each material, or `null` to hide that tile. Omitted
materials use Phaser's white texture. All tops share one Geometry3D and all sides
share another, allowing native World3D batching by geometry and texture.

The optional `placement(placement)` resolver returns one of:

- `{ type: 'mesh', geometry, texture?, frame?, tint? }`, where `geometry` is an
  existing native Geometry3D or a geometry key in the host World3D.
- `{ type: 'billboard', texture, width, height, upright?, frame?, tint? }`.
- `null` to skip that placement.

Placements are skipped by default. Generated terrain placements may describe the
same tiles already drawn by the adapter; select only the desired props, units or
structures in the resolver. The adapter does not load GLTF or infer artwork.
Load textures and native geometry in the host scene before syncing.

Placement positions combine the target axial/elevation center with the authored
world-unit offset recovered from the source placement geometry. Changing elevation
step or board spacing therefore keeps newly spawned and moved Koota units attached
to their rendered tile. Uniform scale and mesh rotation come from the live record. Billboard width
and height are world units before placement scale; they stand at the position by
the middle of their bottom edge. Upright billboards rotate around the vertical
axis to face the camera. Set `upright: false` for full camera facing. Their screen
rotation is reset to zero rather than applying a mesh's world yaw.

`pickPointer(pointer, camera?, maxDistance?)` respects World3D and scene-camera
transforms and refreshes the native 3D camera before creating its ray. `pickRay(ray, maxDistance?)` accepts a native 3D ray. Both return
`{ kind, tileKey, placementId?, distance, x, y, z }` or `null`. Tile picking uses
exact hex tops at their actual elevations and rejects the empty corners of their
bounding boxes. Picking retains the last synchronized tile positions until the next sync, even
when the caller edits its input plan. Side faces are not selectable. Placement picking uses Phaser's
native bounds tests: boxes for meshes and spheres for billboards. Transparent
texture pixels are not tested. Picking considers only objects owned by this
adapter. Use the hit with the existing gameplay interaction APIs.

`meshes` exposes a snapshot of native objects for inspection. Subsequent syncs
retain mesh identity across material and transform updates, replace meshes when
the presentation geometry changes, and remove objects absent from the next
snapshot. Call `dispose()` before destroying the host World3D. Teardown is
idempotent and releases the adapter's meshes and geometry buffers. A resolver
that disposes the board aborts the current sync with a disposed error; it cannot
create meshes after teardown. Host textures,
placement geometry and the Koota world remain caller owned. Dispose also removes
its two geometry-cache entries using the field verified in Phaser 4.3 source;
Phaser's generated declarations omit that cache field.

The entrypoint imports Phaser only for types and can be imported in Node without
initializing browser globals. Phaser is an optional peer dependency; consumers
using this adapter provide Phaser 4.3 or later in the 4.x series.
