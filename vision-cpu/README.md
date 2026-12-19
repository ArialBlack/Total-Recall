# vision-cpu

A small service that describes photos on the CPU with
[Florence-2-base](https://huggingface.co/microsoft/Florence-2-base). Total Recall uses it only as a fallback:
when the main AI model declines to describe a photo, the app asks vision-cpu instead
(`server/ai/vision-cpu.ts`). Nothing leaves your server.

[NudeNet](https://github.com/notAI-tech/NudeNet) runs first; what it detects is appended to the
description, so such photos are still findable.

## Running

`docker-compose.local.yml` starts it and points the app at it (`VISION_CPU_URL=http://vision-cpu:8080`).
For the dev setup:

```bash
docker compose up -d vision-cpu     # http://localhost:7080; then VISION_CPU_URL=http://localhost:7080
```

The model is downloaded at build time at a pinned revision (`model_ref.py`, `download_models.py`), so the
service starts without network access. It is the
[florence-community](https://huggingface.co/florence-community/Florence-2-base) conversion of the same weights
for the Florence-2 implementation built into transformers: no code is loaded from the model's repository.
The image is about 3 GB (CPU-only torch); it needs about 2 GB of memory and takes roughly 30 seconds per photo.

## API

- `GET /health` — 200 once the models are loaded (the Docker healthcheck).
- `POST /caption` — multipart with `file` (the image) → `{ "description": "…", "nsfw_detection": { … } }`.
