from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import JSONResponse
from PIL import Image
from transformers import AutoProcessor, AutoModelForCausalLM
from nudenet import NudeDetector
import torch
import io
import logging
import tempfile

from huggingface_hub import snapshot_download

from model_ref import MODEL, REVISION

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="vision-cpu")

# The models, loaded at startup
model = None
processor = None
nude_detector = None
device = "cpu"

# NudeNet scores: above REPORT_SCORE a detection goes into the description, above LOG_SCORE into the log
REPORT_SCORE = 0.3
LOG_SCORE = 0.2


@app.on_event("startup")
async def load_model():
    """Loads Florence-2 and NudeNet when the service starts"""
    global model, processor, nude_detector
    try:
        logger.info("Loading Florence-2-base...")
        # From the snapshot of the pinned revision, downloaded when the image was built (download_models.py)
        path = snapshot_download(MODEL, revision=REVISION, local_files_only=True)
        processor = AutoProcessor.from_pretrained(path, trust_remote_code=True)
        model = AutoModelForCausalLM.from_pretrained(
            path,
            torch_dtype=torch.float32,
            trust_remote_code=True
        ).to(device)
        model.eval()
        logger.info("✓ Florence-2 loaded")

        logger.info("Loading the NudeNet detector...")
        nude_detector = NudeDetector()
        logger.info("✓ NudeNet loaded")
    except Exception as e:
        logger.error(f"Could not load a model: {e}")
        raise


@app.get("/health")
async def health():
    """For the Docker healthcheck"""
    if model is None or processor is None:
        raise HTTPException(status_code=503, detail="Model not loaded")
    return {"status": "healthy", "model": "Florence-2-base"}


@app.post("/caption")
async def caption(file: UploadFile = File(...), userContext: str | None = Form(default=None)):
    """
    Describes an image with Florence-2; NudeNet detections are appended.

    Args:
        file: the image (multipart/form-data)
        userContext: accepted for compatibility and not used: the app keeps the user's note on its own,
            and in a photo caption it would only repeat it

    Returns:
        {"description": "...", "nsfw_detection": {...}}
    """
    if model is None or processor is None or nude_detector is None:
        raise HTTPException(status_code=503, detail="Model not loaded yet")

    try:
        content = await file.read()
        image = Image.open(io.BytesIO(content)).convert("RGB")

        # NudeNet reads a file: a temporary one per request
        with tempfile.NamedTemporaryFile(suffix=".jpg") as temp:
            image.save(temp, format="JPEG")
            temp.flush()
            detections = nude_detector.detect(temp.name)

        nsfw_elements = []
        logged = []
        max_score = 0.0
        for detection in detections:
            class_name = detection['class']
            score = detection['score']
            max_score = max(max_score, score)
            if score > REPORT_SCORE:
                nsfw_elements.append(f"{class_name} ({score:.2f})")
            if score > LOG_SCORE:
                logged.append(f"{class_name} ({score:.2f})")

        logger.info(f"NudeNet detected: {logged if logged else 'nothing significant'}")

        task_prompt = "<MORE_DETAILED_CAPTION>"
        inputs = processor(text=task_prompt, images=image, return_tensors="pt").to(device)

        with torch.no_grad():
            generated_ids = model.generate(
                input_ids=inputs["input_ids"],
                pixel_values=inputs["pixel_values"],
                max_new_tokens=256,
                num_beams=3,
                do_sample=False
            )

        generated_text = processor.batch_decode(generated_ids, skip_special_tokens=False)[0]
        parsed_answer = processor.post_process_generation(
            generated_text,
            task=task_prompt,
            image_size=(image.width, image.height)
        )

        description = parsed_answer.get("<MORE_DETAILED_CAPTION>", "")
        if nsfw_elements:
            description = f"{description} [NudeNet detected: {', '.join(nsfw_elements)}]"

        logger.info(f"✓ Described: {description[:100]}...")

        return JSONResponse({
            "description": description,
            "model": "Florence-2-base + NudeNet",
            "device": device,
            "nsfw_detection": {
                "detected": len(nsfw_elements) > 0,
                "max_score": round(max_score, 3),
                "elements": nsfw_elements
            }
        })

    except Exception as e:
        logger.error(f"Could not process the image: {e}")
        raise HTTPException(status_code=500, detail=f"Processing failed: {str(e)}")
