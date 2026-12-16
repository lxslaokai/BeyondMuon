FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1 TORCH_COMPILE_DISABLE=1
WORKDIR /lab
COPY requirements-course.txt ./
RUN python -m pip install --no-cache-dir -r requirements-course.txt && useradd --create-home runner
COPY . .
RUN mkdir -p /lab/runs && chown runner:runner /lab/runs
USER runner
CMD ["python", "-m", "unittest", "discover", "-s", "tests", "-v"]
