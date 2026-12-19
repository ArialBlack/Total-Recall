"""Downloads the models into the image at build time, so the service starts without the network."""
from huggingface_hub import snapshot_download
from transformers import AutoProcessor, Florence2ForConditionalGeneration
from nudenet import NudeDetector

from model_ref import MODEL, REVISION

# The repository at the pinned revision; the service loads it from this snapshot only
path = snapshot_download(MODEL, revision=REVISION)
AutoProcessor.from_pretrained(path)
Florence2ForConditionalGeneration.from_pretrained(path)
NudeDetector()
print("models ready")
