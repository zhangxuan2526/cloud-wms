FROM python:3.12-slim

# 时区（香港）
ENV TZ=Asia/Hong_Kong \
    PYTHONUNBUFFERED=1 \
    PORT=8000

WORKDIR /app

# 本项目零第三方依赖（纯标准库 + SQLite），无需 pip install
COPY . .

# 数据库文件所在目录（可挂卷持久化）
VOLUME ["/app/data"]
ENV WMS_DB=/app/data/warehouse.db

EXPOSE 8000

CMD ["python3", "app.py"]
