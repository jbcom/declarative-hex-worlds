import { defineConfig } from 'tsup';

const external = [
  'declarative-hex-worlds',
  /^declarative-hex-worlds\//,
  'koota',
  'koota/react',
  'react',
  'three',
];

export default defineConfig([
  {
  entry: {
    index: 'src/index.ts',
    accessories: 'src/accessories/index.ts',
    actors: 'src/actors/index.ts',
    blueprint: 'src/scenario/blueprint.ts',
    catalog: 'src/scenario/catalog.ts',
    compatibility: 'src/interop/compatibility.ts',
    commands: 'src/commands/index.ts',
    coverage: 'src/interop/coverage.ts',
    'asset-source': 'src/asset-source/index.ts',
    camera: 'src/camera/index.ts',
    normalize: 'src/normalize/index.ts',
    overlay: 'src/overlay/index.ts',
    'texture-binding': 'src/texture-binding/index.ts',
    terrain: 'src/terrain/index.ts',
    classifiers: 'src/classifiers/index.ts',
    canvas2d: 'src/canvas2d/index.ts',
    phaser: 'src/phaser/index.ts',
    coordinates: 'src/coordinates/index.ts',
    gameboard: 'src/gameboard/index.ts',
    grid: 'src/coordinates/grid.ts',
    interop: 'src/interop/index.ts',
    koota: 'src/koota/index.ts',
    layout: 'src/coordinates/layout.ts',
    movement: 'src/movement/index.ts',
    navigation: 'src/gameboard/navigation.ts',
    occupancy: 'src/gameboard/occupancy.ts',
    patrol: 'src/patrol/index.ts',
    pieces: 'src/pieces/index.ts',
    projection: 'src/coordinates/projection.ts',
    quests: 'src/quests/index.ts',
    recipe: 'src/scenario/recipe.ts',
    registry: 'src/scenario/registry.ts',
    react: 'src/react/index.ts',
    'react-elements': 'src/react-elements/index.ts',
    'rule-types': 'src/rules/rule-types.ts',
    rules: 'src/rules/index.ts',
    runtime: 'src/runtime/index.ts',
    scenario: 'src/scenario/index.ts',
    'recipe-generation-wiring': 'src/scenario/recipe-generation-wiring.ts',
    selectors: 'src/selectors/index.ts',
    simulation: 'src/simulation/index.ts',
    systems: 'src/systems/index.ts',
    sculpt: 'src/sculpt/index.ts',
    three: 'src/three/index.ts',
    traits: 'src/traits/index.ts',
    errors: 'src/errors/index.ts',
    types: 'src/types/index.ts',
    validation: 'src/rules/validation.ts',
    'world-rules': 'src/systems/world-rules-system.ts',
    cli: 'src/cli/cli.ts',
    bootstrap: 'src/cli/commands/bootstrap/index.ts',
    ingest: 'src/ingest/index.ts',
    'manifest/free': 'src/manifest/free.ts',
    'manifest/schema': 'src/manifest/schema.ts',
    'bootstrap/upstream-layout': 'src/cli/commands/bootstrap/upstream-layout.ts',
    'examples/blueprint-board-usage': 'examples/blueprint-board-usage.ts',
  },
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  // Shared chunks keep Koota trait identities stable when consumers mix package subpaths.
  splitting: true,
  // Explicit: esbuild tree-shakes ESM by default but treeshake:true enables Rollup-level
  // tree-shaking for the bundled dependencies (honeycomb-grid, seedrandom, citty, yauzl).
  treeshake: true,
  // Keep process-wide runtime registration out of chunks shared with ./core.
  // Its entry still shares pure helpers and Koota traits with the other entries.
  esbuildPlugins: [{
    name: 'isolate-recipe-runtime-registration',
    setup(build) {
      build.onResolve({ filter: /recipe-generation-wiring$/ }, (args) => {
        if (args.kind === 'entry-point') return;
        return { path: './recipe-generation-wiring.js', external: true };
      });
    },
  }],
  esbuildOptions(options) {
    options.sourcesContent = false;
  },
    // Bundling model: dependencies are BUNDLED, peerDependencies are EXTERNAL.
    // - honeycomb-grid, seedrandom, citty, yauzl: runtime dependencies → bundled (no `external` entry)
    // - koota, koota/react, react, three: peerDependencies → external (consumers supply these)
    // - declarative-hex-worlds/* self-references: external to avoid duplication across subpath chunks
    external,
  },
]);
