"""Downloads the models into the image at build time, so the service starts without the network."""
from huggingface_hub import snapshot_download
from transformers import AutoModelForCausalLM, AutoProcessor
from nudenet import NudeDetector

from model_ref import MODEL, REVISION

# The repository at the pinned revision; loading from its folder keeps the model's code to it
path = snapshot_download(MODEL, revision=REVISION)
AutoProcessor.from_pretrained(path, trust_remote_code=True)
AutoModelForCausalLM.from_pretrained(path, trust_remote_code=True)
NudeDetector()
print("models ready")
