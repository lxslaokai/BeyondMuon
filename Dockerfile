FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1 TORCH_COMPILE_DISABLE=1
WORKDIR /lab
RUN useradd --create-home runner
COPY . .
RUN mkdir -p /lab/runs && chown -R runner:runner /lab
USER runner
CMD ["python", "-m", "unittest", "discover", "-s", "tests", "-v"]
