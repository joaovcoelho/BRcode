# Vendor patches

Apply with `git apply patches/<name>.patch` after checking out the `vendor/vscode` tag.
`scripts/vendor-patches.js` applies them in memory while esbuild bundles the sidecar (build-eh and the sidecar tests), so the submodule stays untouched. The build fails when a patch no longer applies.

Do not edit files inside the submodule working tree.

- `files-nodejs-recursive-watch.patch`: the vendor Node.js file watcher also serves recursive requests (no @parcel/watcher on Android).
- `ripgrep-path.patch`: VS Code's ripgrep engine runs the bundled `rg` on PATH (no @vscode/ripgrep-universal on Android).
