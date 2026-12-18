"""Evaluate DINOv3 ViT-S nearest-glyph matching on the saved OCR test.

Run with the Casino .venv Python. A preprocessing preview works without the model:
    python scripts/dino_probe.py --preprocess-only
"""

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
if (ROOT / ".deps").is_dir():
    sys.path.insert(0, str(ROOT / ".deps"))
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
EXPECTED = "UNDERTHEPALEMOONWELIVEANDLOVEASONE"
MODEL = "timm/vit_small_patch16_dinov3.lvd1689m"


def normalized_crop(rgb, *, reference=False):
    """Turn varied lighting/colors into black foreground on a white square."""
    pixels = np.asarray(rgb.convert("RGB"), dtype=np.int16)
    if reference:
        background = np.full((1, 1, 3), 255, dtype=np.int16)
        distance = np.max(np.abs(pixels - background), axis=2)
        mask = distance > 80
    else:
        edge = pixels[:8]
        background = np.median(edge, axis=0, keepdims=True)
        distance = np.max(np.abs(pixels - background), axis=2)
        mask = distance > 10
    ys, xs = np.nonzero(mask)
    if not len(xs):
        return Image.new("RGB", (224, 224), "white")
    bounds = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    ink = Image.fromarray((~mask).astype(np.uint8) * 255).crop(bounds)
    scale = min(196 / ink.width, 196 / ink.height)
    ink = ink.resize((max(1, round(ink.width * scale)), max(1, round(ink.height * scale))), Image.Resampling.NEAREST)
    canvas = Image.new("RGB", (224, 224), "white")
    canvas.paste(ink.convert("RGB"), ((224 - ink.width) // 2, (224 - ink.height) // 2))
    return canvas


def load_crops(start, pitch, count, crop_width):
    references = [normalized_crop(Image.open(ROOT / "glyphs" / f"{letter}.png"), reference=True)
                  for letter in LETTERS]
    line = Image.open(ROOT / "tests/assets/underthepalemoonweliveandloveasone.png").convert("RGB")
    queries = []
    for index in range(count):
        left = round(start + index * pitch)
        right = round(start + index * pitch + crop_width)
        queries.append(normalized_crop(line.crop((left, 0, right, line.height))))
    return references, queries


def save_preview(references, queries, target):
    tile = 70
    canvas = Image.new("RGB", (max(len(references), len(queries)) * tile, 2 * (tile + 20)), "#dddddd")
    draw = ImageDraw.Draw(canvas)
    for row, images in enumerate((references, queries)):
        for index, image in enumerate(images):
            canvas.paste(image.resize((tile, tile)), (index * tile, row * (tile + 20)))
            label = LETTERS[index] if row == 0 else EXPECTED[index] if index < len(EXPECTED) else "?"
            draw.text((index * tile + 3, row * (tile + 20) + tile), label, fill="black")
    target.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(target)
    print(f"Preprocessing preview: {target}")


def embed(images, model_name, batch_size):
    import torch
    from transformers import AutoImageProcessor, AutoModel

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"Loading {model_name} on {device}")
    processor = AutoImageProcessor.from_pretrained(model_name)
    model = AutoModel.from_pretrained(model_name).to(device).eval()
    chunks = []
    with torch.inference_mode():
        for start in range(0, len(images), batch_size):
            inputs = processor(images=images[start:start + batch_size], return_tensors="pt").to(device)
            output = model(**inputs).pooler_output.float()
            chunks.append(torch.nn.functional.normalize(output, dim=-1).cpu())
    return torch.cat(chunks)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default=MODEL, help="Hugging Face model ID or local model directory")
    parser.add_argument("--start", type=float, default=24, help="First slot's left edge in the test image")
    parser.add_argument("--pitch", type=float, default=23.25, help="Slot width in test-image pixels")
    parser.add_argument("--crop-width", type=float, default=42, help="Query width, including glyph overlap")
    parser.add_argument("--count", type=int, default=len(EXPECTED))
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--preprocess-only", action="store_true")
    parser.add_argument("--preview", type=Path, default=ROOT / "tmp" / "dino-crops.png")
    args = parser.parse_args()

    references, queries = load_crops(args.start, args.pitch, args.count, args.crop_width)
    save_preview(references, queries, args.preview)
    if args.preprocess_only:
        return
    try:
        embeddings = embed(references + queries, args.model, args.batch_size)
    except OSError as error:
        if "gated repo" in str(error).lower():
            print(f"DINOv3 checkpoint access required: https://huggingface.co/{args.model}", file=sys.stderr)
            print("Accept the model terms and log in to Hugging Face on this machine, then rerun.", file=sys.stderr)
            sys.exit(2)
        raise
    similarities = embeddings[26:] @ embeddings[:26].T
    predictions = similarities.argmax(dim=1).tolist()
    result = "".join(LETTERS[index] for index in predictions)
    correct = sum(a == b for a, b in zip(result, EXPECTED))
    print(f"Expected: {EXPECTED}")
    print(f"DINOv3:  {result}")
    print(f"Exact positions: {correct}/{len(EXPECTED)}")
    for position, scores in enumerate(similarities):
        top = scores.topk(3)
        matches = ", ".join(f"{LETTERS[index]} {score:.3f}" for score, index in zip(top.values.tolist(), top.indices.tolist()))
        print(f"{position + 1:02d} {EXPECTED[position]}: {matches}")
    if result != EXPECTED:
        sys.exit(1)


if __name__ == "__main__":
    main()
