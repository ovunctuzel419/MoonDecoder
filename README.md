# Moon Decoder

Experimental, browser-only alien glyph scanner. The video and captured line remain on the device.

Open the [GitHub Pages app](https://ovunctuzel419.github.io/MoonDecoder/) on a phone and allow camera access. The rear camera starts automatically. Fit one horizontal row of glyphs into the boxes, with one character per box, adjust the box count if needed, and tap **Scan line**.

For a desktop-only local preview, run `node server.js` and open `http://localhost:3000`. Phone browsers need an HTTPS origin for camera access; a plain HTTP LAN address will show a clear message instead.

The first decoder compares overlapping triples of the glyphs in `dist/glyphs` and chooses a full character sequence. It is an experimental prototype: on `tests/assets/underthepalemoonweliveandloveasone.png`, it finds 34 positions but misreads several letters. GitHub Actions publishes `dist` on pushes to `main`.

## DINOv3 evaluation

`scripts/dino_probe.py` uses the CUDA PyTorch environment at `../Casino/.venv` to compare DINOv3 ViT-S embeddings of the 26 reference glyphs against fixed slots from the test line. It exits successfully only if every character matches the expected sentence. `--preprocess-only` saves a crop preview without loading the model. The model's [official checkpoint](https://huggingface.co/facebook/dinov3-vits16-pretrain-lvd1689m) requires accepted access and a Hugging Face login. Transformers dependencies are installed into the ignored `.deps` directory, leaving the Casino environment unchanged. This is an offline evaluation harness; the phone app still uses the older matcher until a replacement passes the test.
