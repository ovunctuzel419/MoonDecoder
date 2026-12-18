# Moon Decoder

Experimental, browser-only alien glyph scanner. The video and captured line remain on the device.

Open the [GitHub Pages app](https://ovunctuzel419.github.io/MoonDecoder/) on a phone. Start the camera, keep one horizontal row of glyphs just above the green guide, and tap **Scan line**. **Use an image** loads a saved screenshot. Spacing, character count, and alignment controls can adjust a captured scan.

For a desktop-only local preview, run `node server.js` and open `http://localhost:3000`. Phone browsers need an HTTPS origin for camera access; a plain HTTP LAN address will show a clear message instead.

The first decoder compares overlapping triples of the glyphs in `dist/glyphs` and chooses a full character sequence. It is an experimental prototype: on `tests/assets/underthepalemoonweliveandloveasone.png`, it finds 34 positions but misreads several letters. GitHub Actions publishes `dist` on pushes to `main`.
