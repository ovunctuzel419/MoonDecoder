# Moon Decoder Camera Lab

A small, browser-only camera preview for checking mobile camera access and color effects before adding alien-glyph recognition. The video remains on the device.

Open the deployed HTTPS Site on a phone, tap **Start camera**, allow camera access, and try the four color filters. **Flip camera** switches between the front and rear cameras when available.

For a desktop-only local preview, run `node server.js` and open `http://localhost:3000`. Phone browsers need an HTTPS origin for camera access; a plain HTTP LAN address will show a clear message instead.

GitHub Actions publishes the static `dist` folder to GitHub Pages on pushes to `main`. No server or build step is required. The `glyphs` and `tests` folders are reference material for the upcoming OCR implementation; the live app does not yet translate text.
