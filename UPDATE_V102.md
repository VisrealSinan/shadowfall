# Shadowfall v102 — 3D hunts

The default Hunt camera follows the hero in perspective. Press **V** while playing, or open **Settings → Visibility → Field camera**, to cycle through Hunt 3D, Overhead 3D and Classic 2D. The preference is saved on the device. A device without WebGL 2 automatically uses Classic.

The title, ten hunting grounds and their Sanctuaries use local WebGL meshes. The renderer builds animated characters from shared model parts, with class colours, equipment details, enemy families, pickup shapes and map-specific scenery. The existing simulation still controls movement, collisions, spells, quests and rewards. The world uses a ground plane, so jumping retains its original cosmetic role.

Menus and portraits retain their painted artwork. Spell effects, some class units, quest illustrations and combat text use the existing canvas art projected onto the field. HUD controls remain in screen space. The camera modes share the same save data and can be changed during a run.

## Verification

Run `node tools/check-syntax.cjs` and `node --test tests/*.test.cjs`. For browser checks, serve this directory at `http://127.0.0.1:4173` with Chrome and Playwright installed. Run `node tools/browser-field3d.cjs` for class, map, town, enemy, special object, input, viewport, preference and WebGL fallback checks. Run `node tools/browser-quests100.cjs` for all map and quest combinations. Screenshots are saved under `artifacts/`.
