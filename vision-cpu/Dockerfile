FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# CPU-only torch: the default wheel carries CUDA (~2 GB more), useless here. torchvision (for the
# image processor) from the same index: the PyPI one is built for CUDA torch and fails to load
# ("torchvision::nms"). pip, setuptools and wheel are upgraded first: the base image's ones have known
# vulnerabilities
COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip setuptools wheel \
    && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.14.1 torchvision==0.29.1 \
    && pip install --no-cache-dir -r requirements.txt

# The models live in the image: the service starts without downloading anything
ENV HF_HOME=/app/hf
COPY model_ref.py download_models.py ./
RUN python download_models.py
ENV HF_HUB_OFFLINE=1

COPY app.py .

# Not root: the code and the models stay read-only to the service
RUN useradd --system --uid 1001 --no-create-home vision
USER vision
ENV HOME=/tmp

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 CMD curl -fsS http://localhost:8080/health > /dev/null || exit 1
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]
