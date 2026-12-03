FROM python:3.10-slim

WORKDIR /app

# Install dependencies
RUN pip install fastapi uvicorn scikit-learn pandas joblib pydantic

# Copy the entire security-engine directory
COPY . /app

EXPOSE 8000

CMD ["uvicorn", "inference_api:app", "--host", "0.0.0.0", "--port", "8000"]