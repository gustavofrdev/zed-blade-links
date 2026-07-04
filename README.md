# Blade Links for Zed

Zed extension that bridges Laravel Blade views and frontend assets:

- **Go-to-definition for inline JS handlers** — ctrl+click on `f` in `onclick="f()"` jumps to the function definition inside your `public/` JS files (`function f(...)`, `const f =`, `window.f =`, `f: function`, `f = () =>`).
- **Clickable asset links** — `asset('assets/js/app.js')`, `mix(...)`, `secure_asset(...)` and plain `src="assets/..."` / `href="assets/..."` become links to the real file under `public/`.

Runs as a lightweight zero-dependency Node language server alongside your existing PHP/Laravel language servers — it only adds links and definitions, nothing else changes.

## Requirements

- A project with a `public/` directory at the workspace root (standard Laravel layout).
- Node.js (Zed's managed runtime is used automatically).

## How it works

On go-to-definition inside a Blade file, the server scans `.js` files under `public/` (skipping `node_modules`, `vendor` and `*.min.js`) for a matching declaration and returns every match, so ambiguous names show a picker.

## Development

```bash
cargo build --target wasm32-wasip1
```

Then use `zed: install dev extension` pointing at this directory. The Node language server lives in [`server/server.js`](server/server.js) and is embedded into the WASM binary at build time.

## License

MIT
