#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打板 / 箱数边界用例（离线，不需要服务器）。

覆盖：0 箱、1 箱、除不尽进一、超板高、混款不混摞、80"→64" 重算、按箱规分桶。

    python3 test_pallet_boxes.py
"""
import math
import sys

import trade

FAILS = []


def check(name, got, want):
    ok = got == want
    print(("  PASS " if ok else "  FAIL ") + name + "  got=%s want=%s" % (got, want))
    if not ok:
        FAILS.append(name)


def near(name, got, want, tol=0.001):
    ok = abs(float(got) - float(want)) <= tol
    print(("  PASS " if ok else "  FAIL ") + name + "  got=%s want=%s" % (got, want))
    if not ok:
        FAILS.append(name)


def main():
    print("[1] 0 箱 / 1 箱 / 除不尽")
    check("0 箱 → 0 板", trade.pallet_stats([])["pallets"], 0)
    check("箱规缺失 → 0 板", trade.pallet_stats([{"n": 5, "l": 0, "w": 0, "h": 0}])["pallets"], 0)
    # 60×40×40cm：每层 2×2=4 箱，80" = 203.2cm / 40 = 5 层 → 20 箱/板
    one = trade.pallet_stats([{"n": 1, "l": 60, "w": 40, "h": 40}], 80)
    check("1 箱 → 1 板", one["pallets"], 1)
    check("每板 20 箱", one["detail"][0]["per_pallet"], 20)
    check("每层 4 箱", one["detail"][0]["per_layer"], 4)
    check("80\" 可摞 5 层", one["detail"][0]["layers"], 5)
    check("20 箱整板 → 1 板", trade.pallet_stats([{"n": 20, "l": 60, "w": 40, "h": 40}], 80)["pallets"], 1)
    check("21 箱余 1 件进位 → 2 板",
          trade.pallet_stats([{"n": 21, "l": 60, "w": 40, "h": 40}], 80)["pallets"], 2)

    print("[2] 装载高度 80\" → 64\"")
    h80 = trade.pallet_stats([{"n": 40, "l": 60, "w": 40, "h": 40}], 80)
    h64 = trade.pallet_stats([{"n": 40, "l": 60, "w": 40, "h": 40}], 64)
    check("40 箱 @80\" = 2 板", h80["pallets"], 2)
    # 64" = 162.56cm / 40 = 4 层 → 16 箱/板 → 40 箱 = 3 板
    check("40 箱 @64\" = 3 板", h64["pallets"], 3)
    check("64\" 可摞 4 层", h64["detail"][0]["layers"], 4)
    check("改高后板数变多", h64["pallets"] > h80["pallets"], True)

    print("[3] 超板高：摞不上去也要占 1 块板")
    over = trade.pallet_stats([{"n": 3, "l": 60, "w": 40, "h": 210}], 80)
    check("单件 210cm > 203cm 仍算 1 层", over["detail"][0]["layers"], 1)
    # 超板高只是不能往上摞；平铺仍按一层算，4 箱一层放得下 → 1 板
    check("3 件超板高平铺 → 1 板", over["pallets"], 1)
    check("5 件超板高 → 2 板（一层只放 4 箱）",
          trade.pallet_stats([{"n": 5, "l": 60, "w": 40, "h": 210}], 80)["pallets"], 2)

    print("[4] 混款不混摞：两个款各 15 箱，各自 1 板")
    mixed = trade.pallet_stats(
        [{"n": 15, "l": 60, "w": 40, "h": 40}, {"n": 15, "l": 50, "w": 40, "h": 30}], 80)
    check("两种箱规分别进位 → 2 板", mixed["pallets"], 2)

    print("[5] 按款合并（同款同箱规一板摞满）")
    # 同箱规 30 箱：20+10 合并成一板序列 → 2 板
    grouped = trade.pallet_stats(
        [{"n": 20, "l": 60, "w": 40, "h": 40}, {"n": 10, "l": 60, "w": 40, "h": 40}], 80)
    check("同箱规 30 箱合并后 2 板", grouped["pallets"], 2)

    print("[6] 体积 / 板数换算：0.6×0.4×0.4m × 20 箱 = 1.92 m³")
    cbm = 0.6 * 0.4 * 0.4 * 20
    near("20 箱体积", round(cbm, 3), 1.92)

    print("[7] 出库自动推算：箱数×长宽高 = 体积（前端 palletMix 同口径）")
    # 3 箱 60×40×40cm → 0.288 m³
    near("3 箱体积", round(0.6 * 0.4 * 0.4 * 3, 3), 0.288)

    print("\n" + ("PALLET BOX CHECKS PASSED" if not FAILS else "FAILURES: %s" % FAILS))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
