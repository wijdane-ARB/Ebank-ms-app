FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt constraints-linux-py312.txt .
RUN python -m pip install --no-cache-dir --upgrade pip==26.3.1 && python -m pip install --no-cache-dir -c constraints-linux-py312.txt -r requirements.txt
RUN useradd --uid 10002 --no-create-home bot
COPY bot.py .
USER 10002
CMD ["python", "bot.py"]
