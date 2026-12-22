FROM python:3.11-slim

# Create non-root user (UID 1000 is required by Hugging Face Spaces)
RUN useradd -m -u 1000 user

ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

# Install Python dependencies first for better Docker layer caching
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/requirements.txt

# Copy backend application source and tracked sample demo PDF
COPY --chown=user:user api.py /app/api.py
COPY --chown=user:user src/ /app/src/
COPY --chown=user:user sample_data/ /app/sample_data/

# Pre-create writable workspace storage folders owned by UID 1000
RUN mkdir -p /app/vectorstore/projects /app/projects \
    && chown -R user:user /app \
    && chmod -R 775 /app/vectorstore /app/projects

USER user

EXPOSE 7860

CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "7860"]
