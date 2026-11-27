"""
极简二维码生成器（纯 Python 标准库，无任何第三方依赖）
- Byte 模式 / 纠错等级 M / 版本 1-5 / Mask 0
- 输出 PNG 字节流（自己写 PNG 编码，不依赖 Pillow）
用途：给每个商品生成 SKU 二维码
"""
import struct
import zlib

# ---------------- GF(256) ----------------
_EXP = [0] * 512
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _EXP[_i] = _EXP[_i - 255]


def _mul(a, b):
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def _poly_mul(p, q):
    r = [0] * (len(p) + len(q) - 1)
    for i, a in enumerate(p):
        for j, b in enumerate(q):
            r[i + j] ^= _mul(a, b)
    return r


def _rs_generator(n):
    g = [1]
    for i in range(n):
        g = _poly_mul(g, [1, _EXP[i]])
    return g


def _rs_ec(data, n):
    gen = _rs_generator(n)
    rem = [0] * n
    for b in data:
        factor = b ^ rem[0]
        rem = rem[1:] + [0]
        if factor:
            for i in range(n):
                rem[i] ^= _mul(gen[i + 1], factor)
    return rem


# ---------------- 版本参数（纠错等级 M） ----------------
# version: (每块纠错码字, 块数, 每块数据码字)
PARAMS = {
    1: (10, 1, 16),
    2: (16, 1, 28),
    3: (26, 1, 44),
    4: (18, 2, 32),
    5: (24, 2, 43),
}
ALIGN = {1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30]}
REMAINDER = {1: 0, 2: 7, 3: 7, 4: 7, 5: 7}


def _pick_version(nbytes):
    for v in (1, 2, 3, 4, 5):
        ec, blocks, dcw = PARAMS[v]
        if nbytes <= blocks * dcw - 2:
            return v
    raise ValueError("内容过长，建议只放 SKU")


def _make_bits(data, version):
    ec, blocks, dcw = PARAMS[version]
    total_data = blocks * dcw
    bits = []

    def put(val, n):
        for i in range(n - 1, -1, -1):
            bits.append((val >> i) & 1)

    put(0b0100, 4)              # byte mode
    put(len(data), 8)           # 版本 1-9：8 位长度
    for b in data:
        put(b, 8)

    cap = total_data * 8
    put(0, min(4, cap - len(bits)))          # terminator
    while len(bits) % 8:
        bits.append(0)
    codewords = []
    for i in range(0, len(bits), 8):
        v = 0
        for b in bits[i:i + 8]:
            v = (v << 1) | b
        codewords.append(v)
    pad = (0xEC, 0x11)
    i = 0
    while len(codewords) < total_data:
        codewords.append(pad[i % 2])
        i += 1

    # 分块 + 纠错 + 交织
    blocks_data, blocks_ec = [], []
    pos = 0
    for _ in range(blocks):
        chunk = codewords[pos:pos + dcw]
        pos += dcw
        blocks_data.append(chunk)
        blocks_ec.append(_rs_ec(chunk, ec))

    final = []
    for i in range(dcw):
        for b in blocks_data:
            final.append(b[i])
    for i in range(ec):
        for b in blocks_ec:
            final.append(b[i])
    # 剩余位补 0
    out = []
    for c in final:
        for i in range(7, -1, -1):
            out.append((c >> i) & 1)
    out.extend([0] * REMAINDER[version])
    return out


def _build(text, mask=0, debug=False):
    data = text.encode("utf-8")
    version = _pick_version(len(data))
    size = 17 + 4 * version
    mod = [[0] * size for _ in range(size)]
    func = [[False] * size for _ in range(size)]

    def setf(r, c, v):
        if 0 <= r < size and 0 <= c < size:
            mod[r][c] = v
            func[r][c] = True

    # 定位图形 + 分隔符
    for r0, c0 in ((0, 0), (0, size - 7), (size - 7, 0)):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = r0 + dr, c0 + dc
                if not (0 <= r < size and 0 <= c < size):
                    continue
                inner = 0 <= dr <= 6 and 0 <= dc <= 6
                dark = inner and (
                    dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4)
                )
                setf(r, c, 1 if dark else 0)

    # 定时图形
    for i in range(8, size - 8):
        v = 1 if i % 2 == 0 else 0
        setf(6, i, v)
        setf(i, 6, v)

    # 校正图形
    pos = ALIGN[version]
    for r0 in pos:
        for c0 in pos:
            if (r0, c0) in ((6, 6), (6, size - 7), (size - 7, 6)):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    dark = max(abs(dr), abs(dc)) in (0, 2)
                    setf(r0 + dr, c0 + dc, 1 if dark else 0)

    # 预留格式信息区
    for i in range(9):
        if i == 6:      # 第 6 行/列是定时图形，不能覆盖
            continue
        setf(8, i, 0)
        setf(i, 8, 0)
    for i in range(8):
        setf(8, size - 1 - i, 0)
        setf(size - 1 - i, 8, 0)
    setf(size - 8, 8, 1)  # dark module

    # 数据放置
    bits = _make_bits(data, version)
    idx = 0
    right = size - 1
    while right >= 1:
        if right == 6:
            right = 5
        upward = ((right + 1) & 2) == 0
        for vert in range(size):
            r = size - 1 - vert if upward else vert
            for j in range(2):
                c = right - j
                if not func[r][c]:
                    bit = bits[idx] if idx < len(bits) else 0
                    if _mask_hit(mask, r, c):
                        bit ^= 1
                    mod[r][c] = bit
                    idx += 1
        right -= 2

    # 格式信息（纠错 M = 00）
    fmt = (0b00 << 3) | mask
    rem = fmt << 10
    for _ in range(5):
        if rem.bit_length() >= 11:
            rem ^= 0x537 << (rem.bit_length() - 11)
    val = ((fmt << 10) | rem) ^ 0x5412

    def bit(i):
        return (val >> i) & 1

    for i in range(6):
        setf(i, 8, bit(i))
    setf(7, 8, bit(6))
    setf(8, 8, bit(7))
    setf(8, 7, bit(8))
    for i in range(9, 15):
        setf(8, 14 - i, bit(i))
    for i in range(8):
        setf(8, size - 1 - i, bit(i))
    for i in range(8, 15):
        setf(size - 15 + i, 8, bit(i))
    setf(size - 8, 8, 1)

    if debug:
        free = sum(1 for r in range(size) for c in range(size) if not func[r][c])
        return mod, func, free, idx
    return mod



def _penalty(mod):
    """按 ISO/IEC 18004 的 4 条规则给掩码后的符号打分（越小越好）"""
    n = len(mod)
    score = 0

    # 规则1：连续同色 >= 5
    for line in list(mod) + [[mod[r][c] for r in range(n)] for c in range(n)]:
        run = 1
        for i in range(1, n):
            if line[i] == line[i - 1]:
                run += 1
            else:
                if run >= 5:
                    score += 3 + run - 5
                run = 1
        if run >= 5:
            score += 3 + run - 5

    # 规则2：2x2 同色块
    for r in range(n - 1):
        for c in range(n - 1):
            v = mod[r][c]
            if v == mod[r][c + 1] == mod[r + 1][c] == mod[r + 1][c + 1]:
                score += 3

    # 规则3：类定位图形 1:1:3:1:1
    pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
    pat_rev = pat[::-1]
    for r in range(n):
        row = mod[r]
        for c in range(n - 10):
            seg = row[c:c + 11]
            if seg == pat or seg == pat_rev:
                score += 40
    for c in range(n):
        col = [mod[r][c] for r in range(n)]
        for r in range(n - 10):
            seg = col[r:r + 11]
            if seg == pat or seg == pat_rev:
                score += 40

    # 规则4：黑白比例偏离 50%
    dark = sum(sum(row) for row in mod)
    k = abs(dark * 20 - n * n * 10) // (n * n)
    score += 10 * k
    return score


def _mask_hit(mask, i, j):
    """8 种标准掩码条件（True 表示该模块取反）"""
    if mask == 0:
        return (i + j) % 2 == 0
    if mask == 1:
        return i % 2 == 0
    if mask == 2:
        return j % 3 == 0
    if mask == 3:
        return (i + j) % 3 == 0
    if mask == 4:
        return (i // 2 + j // 3) % 2 == 0
    if mask == 5:
        return (i * j) % 2 + (i * j) % 3 == 0
    if mask == 6:
        return ((i * j) % 2 + (i * j) % 3) % 2 == 0
    return ((i + j) % 2 + (i * j) % 3) % 2 == 0


def build_matrix(text, mask=None, debug=False):
    """mask=None 时自动选最优掩码；指定 0-7 则强制使用"""
    if mask is not None:
        return _build(text, mask, debug)
    best, best_score = None, None
    for m in range(8):
        mod = _build(text, m)
        sc = _penalty(mod)
        if best_score is None or sc < best_score:
            best, best_score = mod, sc
    return best


# ---------------- PNG 输出 ----------------
def _chunk(tag, data):
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def to_png(matrix, scale=8, quiet=4):
    size = len(matrix)
    dim = (size + quiet * 2) * scale
    raw = bytearray()
    for y in range(dim):
        raw.append(0)
        my = y // scale - quiet
        for x in range(dim):
            mx = x // scale - quiet
            dark = 0 <= my < size and 0 <= mx < size and matrix[my][mx]
            raw.append(0 if dark else 255)
    png = b"\x89PNG\r\n\x1a\n"
    png += _chunk(b"IHDR", struct.pack(">IIBBBBB", dim, dim, 8, 0, 0, 0, 0))
    png += _chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += _chunk(b"IEND", b"")
    return png


def make_png(text, scale=8):
    return to_png(build_matrix(text), scale=scale)
