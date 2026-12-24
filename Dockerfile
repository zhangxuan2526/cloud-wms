FROM python:3.12-slim

# 时区（香港）
ENV TZ=Asia/Hong_Kong \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

# 先装依赖（利用镜像层缓存）；不配 DATABASE_URL 时会退回 SQLite，照样能跑
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# SQLite 模式下的数据文件目录（配了 DATABASE_URL 就不需要这个卷）
VOLUME ["/app/data"]
ENV WMS_DB=/app/data/warehouse.db

EXPOSE 8000

# 启动前按需铺演示数据（WMS_AUTOSEED=1 且库为空时），随后正常启动服务
CMD ["sh", "-c", "python3 bootstrap_demo.py && exec python3 app.py"]
