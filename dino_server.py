"""Local DINOv3 OCR server. Serve the phone app and decode its cropped line frames."""

import argparse
import base64
import io
import json
import mimetypes
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
APP_ROOT = ROOT / "local-app"
sys.path.insert(0, str(ROOT / "scripts"))
from dino_probe import LETTERS, normalized_crop  # noqa: E402

from PIL import Image  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
from transformers import AutoImageProcessor, AutoModel  # noqa: E402


MODEL_NAME = "timm/vit_small_patch16_dinov3.lvd1689m"
WIDTH = 851
MAX_UPLOAD = 2_000_000


def image_url(image):
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


class Decoder:
    def __init__(self):
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"Loading {MODEL_NAME} on {self.device}", flush=True)
        self.processor = AutoImageProcessor.from_pretrained(MODEL_NAME)
        self.model = AutoModel.from_pretrained(MODEL_NAME).to(self.device).eval()
        self.lock = threading.Lock()
        references = [normalized_crop(Image.open(ROOT / "glyphs" / f"{letter}.png"), reference=True)
                      for letter in LETTERS]
        self.reference_masks = np.stack([self.mask(image) for image in references])
        self.reference_vectors = self.embed(references)
        self.debug_state = {"updated_at": None, "model": MODEL_NAME, "device": self.device}
        print("DINOv3 ready", flush=True)

    @staticmethod
    def mask(image):
        return np.asarray(image.convert("L").resize((32, 32))) < 128

    def embed(self, images):
        chunks = []
        with self.lock, torch.inference_mode():
            for start in range(0, len(images), 8):
                inputs = self.processor(images=images[start:start + 8], return_tensors="pt").to(self.device)
                output = self.model(**inputs).pooler_output.float()
                chunks.append(torch.nn.functional.normalize(output, dim=-1).cpu())
        return torch.cat(chunks)

    def decode(self, line, count):
        if line.width != WIDTH or not 67 <= line.height <= 300:
            raise ValueError(f"Expected a {WIDTH} pixel wide crop strip, 67–300 pixels high")
        if not 3 <= count <= 50:
            raise ValueError("Box count must be between 3 and 50")
        pitch = WIDTH * 0.95 / count
        start = WIDTH * 0.025
        raw_crops = []
        crops = []
        for index in range(count):
            left = round(start + index * pitch)
            right = round(left + pitch)
            raw = line.crop((left, 0, right, line.height))
            raw_crops.append(raw)
            crops.append(normalized_crop(raw))
        vectors = self.embed(crops)
        scores = vectors @ self.reference_vectors.T
        pixel_scores = np.stack([(self.reference_masks == self.mask(crop)).mean(axis=(1, 2))
                                 for crop in crops])
        ink = [round(float(self.mask(crop).mean()), 3) for crop in crops]
        best = []
        methods = []
        for i, row in enumerate(pixel_scores):
            ranked = np.argsort(row)
            if row[ranked[-1]] >= 0.84 and row[ranked[-1]] - row[ranked[-2]] >= 0.04:
                best.append(int(ranked[-1]))
                methods.append("pixel")
            else:
                best.append(int(scores[i].argmax()))
                methods.append("dino")
        result = {
            "text": "".join(LETTERS[index] for index in best),
            "scores": [round(float(pixel_scores[i, index] if methods[i] == "pixel" else scores[i, index]), 4)
                       for i, index in enumerate(best)],
            "methods": methods,
            "ink": ink,
            "pixel_best": [round(float(row.max()), 3) for row in pixel_scores],
            "model": MODEL_NAME,
        }
        self.debug_state = {
            "updated_at": time.time(),
            "model": MODEL_NAME,
            "device": self.device,
            "strip": image_url(line),
            "text": result["text"],
            "slots": [
                {
                    "index": i + 1,
                    "selected": LETTERS[best[i]],
                    "method": methods[i],
                    "ink": ink[i],
                    "raw": image_url(raw_crops[i]),
                    "normalized": image_url(crops[i].resize((112, 112))),
                    "dino": [{"letter": LETTERS[j], "score": round(float(scores[i, j]), 4)}
                             for j in scores[i].argsort(descending=True)[:5].tolist()],
                    "pixel": [{"letter": LETTERS[j], "score": round(float(pixel_scores[i, j]), 4)}
                              for j in np.argsort(pixel_scores[i])[-5:][::-1]],
                }
                for i in range(count)
            ],
        }
        return result


class Handler(BaseHTTPRequestHandler):
    last_debug = 0.0
    def cors(self):
        if self.headers.get("Origin") == "https://ovunctuzel419.github.io":
            self.send_header("Access-Control-Allow-Origin", "https://ovunctuzel419.github.io")
            self.send_header("Vary", "Origin")

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if urlsplit(self.path).path != "/api/decode":
            return self.send_json(404, {"error": "Not found"})
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "3600")
        self.end_headers()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/health":
            return self.send_json(200, {"ready": True, "model": MODEL_NAME})
        target = (APP_ROOT / path.lstrip("/")).resolve() if path != "/" else APP_ROOT / "index.html"
        if not target.is_relative_to(APP_ROOT.resolve()) or not target.is_file():
            return self.send_json(404, {"error": "Not found"})
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(target.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path != "/api/decode":
            return self.send_json(404, {"error": "Not found"})
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 < length <= MAX_UPLOAD:
            return self.send_json(413, {"error": "Crop strip is too large"})
        try:
            count = int(parse_qs(url.query).get("count", ["34"])[0])
            image = Image.open(io.BytesIO(self.rfile.read(length))).convert("RGB")
            started = time.monotonic()
            result = self.server.decoder.decode(image, count)
            result["milliseconds"] = round((time.monotonic() - started) * 1000)
            if time.monotonic() - Handler.last_debug > 5:
                print(f"Live: count={count} text={result['text']} methods={result['methods']} "
                      f"ink={result['ink']} pixel={result['pixel_best']}", flush=True)
                Handler.last_debug = time.monotonic()
            self.send_json(200, result)
        except (OSError, ValueError) as error:
            self.send_json(400, {"error": str(error)})
        except Exception as error:
            print(f"Decode failed: {error}", flush=True)
            self.send_json(500, {"error": "Decoder failed"})


class DebugHandler(Handler):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/debug":
            return self.send_json(200, self.server.decoder.debug_state)
        if path != "/":
            return self.send_json(404, {"error": "Not found"})
        body = (ROOT / "debug.html").read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.send_json(405, {"error": "Read-only dashboard"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--debug-port", type=int, default=8766)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.decoder = Decoder()
    debug_server = ThreadingHTTPServer(("127.0.0.1", args.debug_port), DebugHandler)
    debug_server.decoder = server.decoder
    threading.Thread(target=debug_server.serve_forever, daemon=True).start()
    print(f"Debug dashboard http://127.0.0.1:{args.debug_port}", flush=True)
    print(f"Serving http://127.0.0.1:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
