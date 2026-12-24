FROM python:3.12-slim
# LibreOffice turns the PowerPoint into a PDF that matches it exactly.
RUN apt-get update && apt-get install -y --no-install-recommends libreoffice-impress libcairo2 fonts-dejavu fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY engine ./engine
ENV PORT=8000
CMD ["sh", "-c", "uvicorn engine.main:app --host 0.0.0.0 --port ${PORT}"]
