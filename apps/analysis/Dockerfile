# Build from this folder: docker build apps/analysis
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 PATH=/app/.venv/bin:$PATH
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev
COPY method.py service.py tracing.py ./
USER nobody
EXPOSE 3102
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3102/health', timeout=2)"
CMD ["uvicorn", "service:app", "--host", "0.0.0.0", "--port", "3102"]
