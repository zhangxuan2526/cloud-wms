#!/usr/bin/env python3
"""
手机扫码演示入口：一条命令启动 HTTPS 服务，并在终端打印可扫的二维码。

用法：
    python3 run_https.py            # 默认 8443 端口，自动生成自签证书
    PORT=9443 python3 run_https.py  # 换端口

为什么用 HTTPS：浏览器只允许 https（或 localhost）页面调用摄像头，
手机用局域网 IP 直接开 http 是打不开摄像头的。

手机第一次打开会提示「证书不受信任 / 继续访问」→ 点继续即可，
接着就能用摄像头扫码（只有这一次需要点）。
"""
import os
import socket
import ssl
import subprocess
import sys
from http.server import ThreadingHTTPServer

import app as wms
import qr


def lan_ip() -> str:
    """拿到本机在局域网里的 IP（手机和电脑连同一个 WiFi 才能访问）"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return "127.0.0.1"
    finally:
        s.close()


def ensure_cert(ip: str):
    """生成自签证书（只在第一次运行时生成）"""
    cert_dir = os.path.join(wms.BASE_DIR, "certs")
    os.makedirs(cert_dir, exist_ok=True)
    cert = os.path.join(cert_dir, "cert.pem")
    key = os.path.join(cert_dir, "key.pem")
    if os.path.exists(cert) and os.path.exists(key):
        return cert, key
    san = "subjectAltName=IP:%s,IP:127.0.0.1,DNS:localhost" % ip
    cmd = [
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
        "-keyout", key, "-out", cert, "-days", "365",
        "-subj", "/CN=%s" % ip, "-addext", san,
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True)
    except Exception as e:
        print("生成证书失败：", e)
        print("请确认电脑装了 openssl（macOS 自带），或改用 http 模式只能手动输入条码。")
        sys.exit(1)
    return cert, key


def print_qr(text: str):
    """在终端打印二维码（纯字符，不依赖第三方库）"""
    try:
        m = qr.build_matrix(text)
    except Exception:
        return
    quiet = 1
    size = len(m)
    line = "  " + "  " * (size + quiet * 2)
    print(line)
    for y in range(-quiet, size + quiet):
        row = "  "
        for x in range(-quiet, size + quiet):
            dark = 0 <= y < size and 0 <= x < size and m[y][x]
            row += "██" if dark else "  "
        print(row)
    print(line)


def main():
    port = int(os.environ.get("PORT", "8443"))
    ip = lan_ip()
    cert, key = ensure_cert(ip)

    wms.init_db()
    srv = ThreadingHTTPServer(("0.0.0.0", port), wms.Handler)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)

    url = "https://%s:%d" % (ip, port)
    print("=" * 58)
    print("  仓库系统 · 手机演示已启动")
    print("  电脑打开：  %s" % url)
    print("  手机打开：  %s   ← 扫下面的码" % url)
    print("  账号：admin / admin123    仓务员 keeper / keeper123")
    print("  手机第一次打开会提示证书不安全 → 点「继续访问 / 高级 → 继续」")
    print("=" * 58)
    print_qr(url)
    print("  （手机和电脑要连同一个 WiFi；二维码来自下面这个地址）")
    print(url)
    print("=" * 58)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")


if __name__ == "__main__":
    main()
