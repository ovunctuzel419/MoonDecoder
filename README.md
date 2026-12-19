# Moon Decoder

Live phone-camera scanner for a fixed alien glyph alphabet. The [GitHub Pages app](https://ovunctuzel419.github.io/MoonDecoder/) and the local version in `local-app/` stream cropped strips to a DINOv3 server on this PC.

## Local phone scanner

The phone page starts the rear camera automatically and shows five alignment boxes by default. It sends the boxed strip about twice a second while the page is visible. Use the `−` and `+` buttons to match the number of glyphs. The PC server uses pixel-template matching for clear crops and DINOv3 ViT-S for ambiguous ones. It does not save the camera image.

Run the server with `..\Casino\.venv\Scripts\python.exe dino_server.py`. It binds to `127.0.0.1:8765`. Run `tools\cloudflared.exe tunnel --no-autoupdate --url http://127.0.0.1:8765` for phone HTTPS access. The tunnel passes cropped images through Cloudflare. Its URL is temporary and changes after a restart. The current URL is saved locally in ignored `tmp/phone-url.txt`. The GitHub Pages client currently contains that temporary URL in `dist/app.js`, so it must be updated and redeployed after a tunnel restart. The site needs this PC and tunnel running to decode.

The server and tunnel currently run as hidden background processes, with PIDs in `tmp/dino-server.pid` and `tmp/cloudflared.pid`. They continue while this PC is on, but do not restart automatically after a reboot.

Open `http://127.0.0.1:8766` on this PC for the live debug dashboard. It shows the most recent strip, each raw and normalized character crop, and the top five matches from DINOv3 and the pixel matcher. The dashboard keeps the latest frame in memory only and is not exposed through the Cloudflare tunnel. It updates while the phone page is visible and streaming.

An aligned synthetic five-character strip made from `glyphs/` decoded `HELLO` correctly through the tunnel in 125 ms of server processing. Phone camera accuracy remains unverified. The saved 34-character test image still fails badly, so longer lines need more work.

## Model evaluation

`scripts/dino_probe.py` compares reference glyphs against fixed slots in the saved test image. It exits successfully only if every character matches the expected sentence. `--preprocess-only` saves a crop preview without loading the model. It defaults to the public [timm DINOv3 ViT-S checkpoint](https://huggingface.co/timm/vit_small_patch16_dinov3.lvd1689m); Meta's [original checkpoint](https://huggingface.co/facebook/dinov3-vits16-pretrain-lvd1689m) can be selected with `--model` after access approval. Transformers and timm dependencies are installed in ignored `.deps`, leaving the Casino environment unchanged. Isolated DINO glyph similarity read only 3 of 34 positions in the saved test; a sweep of 90 crop alignments reached at most 4 of 34.
