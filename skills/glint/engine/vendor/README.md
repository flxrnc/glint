# vendor

- `three.module.js` is three.js r160 (MIT, see `LICENSE`), unmodified.
- `addons/utils/BufferGeometryUtils.js` and `addons/loaders/GLTFLoader.js` come from the same release (`examples/jsm`), unmodified.

Film pages map the bare import `three` to this file with an import map, so the addons resolve it too.
