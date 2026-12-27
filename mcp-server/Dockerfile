FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt constraints-linux-py312.txt .
RUN python -m pip install --no-cache-dir --upgrade pip==26.3.1 && python -m pip install --no-cache-dir -c constraints-linux-py312.txt -r requirements.txt
RUN useradd --uid 10001 --no-create-home mcp
COPY app.py ai_mcp.py inspect_tools.py .
USER 10001
EXPOSE 8062
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8062", "--no-access-log"]
