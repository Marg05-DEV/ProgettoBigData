FROM python:3.11-slim

WORKDIR /app

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code and sample dataset
COPY . .

ENV HOST=0.0.0.0
ENV PORT=8050
ENV DATA_DIR=/app/esempi\ csv

EXPOSE 8050

CMD ["python", "app.py"]
