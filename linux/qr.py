"""Minimal ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1-10)."""

# GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
_GF_EXP = [0] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(255):
    _GF_EXP[_i] = _x
    _GF_EXP[_i + 255] = _x
    _GF_LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_generator(degree: int) -> list[int]:
    poly = [1]
    for i in range(degree):
        root = _GF_EXP[i]
        next_poly = [0] * (len(poly) + 1)
        for j, coef in enumerate(poly):
            next_poly[j] ^= coef
            next_poly[j + 1] ^= _gf_mul(coef, root)
        poly = next_poly
    return poly


def _rs_encode(data: list[int], ec_count: int) -> list[int]:
    gen = _rs_generator(ec_count)
    buf = list(data) + [0] * ec_count
    for i in range(len(data)):
        coef = buf[i]
        if coef:
            for j in range(1, len(gen)):
                buf[i + j] ^= _gf_mul(gen[j], coef)
    return buf[len(data):]


# (version, total_data_codewords, ec_per_block, g1_blocks, g1_data, g2_blocks, g2_data, align_coords)
_VERSIONS_M = [
    (1, 16, 10, 1, 16, 0, 0, ()),
    (2, 28, 16, 1, 28, 0, 0, (6, 18)),
    (3, 44, 26, 1, 44, 0, 0, (6, 22)),
    (4, 64, 18, 2, 32, 0, 0, (6, 26)),
    (5, 86, 24, 2, 43, 0, 0, (6, 30)),
    (6, 108, 16, 4, 27, 0, 0, (6, 34)),
    (7, 124, 18, 4, 31, 0, 0, (6, 22, 38)),
    (8, 154, 22, 2, 38, 2, 39, (6, 24, 42)),
    (9, 182, 22, 3, 36, 2, 37, (6, 26, 46)),
    (10, 216, 26, 4, 43, 1, 44, (6, 28, 50)),
]


def _encode_data_bits(payload: bytes) -> tuple[tuple, list[int]]:
    length = len(payload)
    spec = None
    for entry in _VERSIONS_M:
        version, total_data = entry[0], entry[1]
        count_bits = 8 if version <= 9 else 16
        needed_bits = 4 + count_bits + length * 8
        if needed_bits <= total_data * 8:
            spec = entry
            break
    if spec is None:
        raise ValueError("Payload too long for QR versions 1-10")

    version, total_data = spec[0], spec[1]
    count_bits = 8 if version <= 9 else 16
    bits: list[int] = []

    def push(val: int, width: int) -> None:
        for shift in range(width - 1, -1, -1):
            bits.append((val >> shift) & 1)

    push(0b0100, 4)  # Byte mode
    push(length, count_bits)
    for byte in payload:
        push(byte, 8)

    cap = total_data * 8
    terminator = min(4, cap - len(bits))
    bits.extend([0] * terminator)
    while len(bits) % 8:
        bits.append(0)

    codewords = [
        sum(bits[i + b] << (7 - b) for b in range(8))
        for i in range(0, len(bits), 8)
    ]
    pad = (0xEC, 0x11)
    idx = 0
    while len(codewords) < total_data:
        codewords.append(pad[idx & 1])
        idx += 1

    return spec, codewords


def _interleave(spec: tuple, codewords: list[int]) -> list[int]:
    _, _, ec_len, g1_n, g1_d, g2_n, g2_d, _ = spec
    data_blocks: list[list[int]] = []
    ec_blocks: list[list[int]] = []
    pos = 0
    for count, width in ((g1_n, g1_d), (g2_n, g2_d)):
        for _ in range(count):
            block = codewords[pos:pos + width]
            pos += width
            data_blocks.append(block)
            ec_blocks.append(_rs_encode(block, ec_len))

    out: list[int] = []
    max_data = max(len(b) for b in data_blocks)
    for i in range(max_data):
        for b in data_blocks:
            if i < len(b):
                out.append(b[i])
    for i in range(ec_len):
        for b in ec_blocks:
            out.append(b[i])
    return out


def _place_finder(grid: list[list[int | None]], reserved: list[list[bool]], r0: int, c0: int) -> None:
    size = len(grid)
    for dr in range(-1, 8):
        for dc in range(-1, 8):
            r, c = r0 + dr, c0 + dc
            if not (0 <= r < size and 0 <= c < size):
                continue
            if 0 <= dr <= 6 and 0 <= dc <= 6:
                on = dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4)
            else:
                on = False
            grid[r][c] = 1 if on else 0
            reserved[r][c] = True


def _place_alignment(grid: list[list[int | None]], reserved: list[list[bool]], r0: int, c0: int) -> None:
    for dr in range(-2, 3):
        for dc in range(-2, 3):
            r, c = r0 + dr, c0 + dc
            on = max(abs(dr), abs(dc)) != 1
            grid[r][c] = 1 if on else 0
            reserved[r][c] = True


def _format_bits(mask_id: int) -> int:
    # ECC Level M = 00
    data = (0b00 << 3) | mask_id
    rem = data << 10
    gen = 0b10100110111
    for shift in range(14, 9, -1):
        if rem & (1 << shift):
            rem ^= gen << (shift - 10)
    return ((data << 10) | rem) ^ 0b101010000010010


def _version_bits(version: int) -> int:
    rem = version << 12
    gen = 0b1111100100101
    for shift in range(17, 11, -1):
        if rem & (1 << shift):
            rem ^= gen << (shift - 12)
    return (version << 12) | rem


def _apply_format(grid: list[list[int]], mask_id: int, version: int) -> None:
    size = len(grid)
    fmt = _format_bits(mask_id)
    for i in range(15):
        bit = (fmt >> (14 - i)) & 1
        # Copy 1 around top-left finder (MSB at (8, 0) .. LSB at (0, 8))
        if i < 6:
            grid[8][i] = bit
        elif i < 8:
            grid[8][i + 1] = bit
        elif i == 8:
            grid[7][8] = bit
        else:
            grid[14 - i][8] = bit
        # Copy 2 around bottom-left and top-right finders
        if i < 7:
            grid[size - 1 - i][8] = bit
        else:
            grid[8][size - 15 + i] = bit

    if version >= 7:
        vbits = _version_bits(version)
        for i in range(18):
            bit = (vbits >> i) & 1
            r, c = i // 3, size - 11 + (i % 3)
            grid[r][c] = bit
            grid[c][r] = bit


def _mask_bit(mask_id: int, r: int, c: int) -> bool:
    if mask_id == 0:
        return (r + c) % 2 == 0
    if mask_id == 1:
        return r % 2 == 0
    if mask_id == 2:
        return c % 3 == 0
    if mask_id == 3:
        return (r + c) % 3 == 0
    if mask_id == 4:
        return (r // 2 + c // 3) % 2 == 0
    if mask_id == 5:
        return (r * c) % 2 + (r * c) % 3 == 0
    if mask_id == 6:
        return ((r * c) % 2 + (r * c) % 3) % 2 == 0
    return ((r + c) % 2 + (r * c) % 3) % 2 == 0


def _penalty(grid: list[list[int]]) -> int:
    size = len(grid)
    score = 0
    # N1: runs of 5+
    for line in grid + [[grid[r][c] for r in range(size)] for c in range(size)]:
        run = 1
        for i in range(1, size):
            if line[i] == line[i - 1]:
                run += 1
            else:
                if run >= 5:
                    score += run - 2
                run = 1
        if run >= 5:
            score += run - 2
    # N2: 2x2 blocks
    for r in range(size - 1):
        for c in range(size - 1):
            v = grid[r][c]
            if v == grid[r][c + 1] == grid[r + 1][c] == grid[r + 1][c + 1]:
                score += 3
    # N3: finder-like patterns
    p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
    p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
    for line in grid + [[grid[r][c] for r in range(size)] for c in range(size)]:
        for i in range(size - 10):
            seg = line[i:i + 11]
            if seg == p1 or seg == p2:
                score += 40
    # N4: dark ratio
    dark = sum(sum(row) for row in grid)
    percent = dark * 100 // (size * size)
    prev5 = abs(percent - (percent % 5) - 50) // 5
    next5 = abs(percent + (5 - percent % 5) - 50) // 5
    score += min(prev5, next5) * 10
    return score


def encode_qr(text: str) -> list[list[bool]]:
    """Return a 2D boolean matrix (True = dark module) for the given text."""
    spec, codewords = _encode_data_bits(text.encode("utf-8"))
    version = spec[0]
    align_coords = spec[7]
    stream = _interleave(spec, codewords)

    size = 17 + 4 * version
    base: list[list[int | None]] = [[None] * size for _ in range(size)]
    reserved: list[list[bool]] = [[False] * size for _ in range(size)]

    _place_finder(base, reserved, 0, 0)
    _place_finder(base, reserved, 0, size - 7)
    _place_finder(base, reserved, size - 7, 0)

    for r in align_coords:
        for c in align_coords:
            if reserved[r][c]:
                continue
            _place_alignment(base, reserved, r, c)

    for i in range(8, size - 8):
        bit = 1 if i % 2 == 0 else 0
        base[6][i] = bit
        reserved[6][i] = True
        base[i][6] = bit
        reserved[i][6] = True

    base[4 * version + 9][8] = 1
    reserved[4 * version + 9][8] = True

    for i in range(9):
        if i != 6:
            reserved[8][i] = True
            reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
        reserved[size - 1 - i][8] = True
    if version >= 7:
        for i in range(6):
            for j in range(3):
                reserved[i][size - 11 + j] = True
                reserved[size - 11 + j][i] = True

    # Place data bits in upward/downward 2-column zig-zag
    bit_stream = [((byte >> shift) & 1) for byte in stream for shift in range(7, -1, -1)]
    bit_idx = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows_iter = range(size - 1, -1, -1) if upward else range(size)
        for r in rows_iter:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    base[r][c] = bit_stream[bit_idx] if bit_idx < len(bit_stream) else 0
                    bit_idx += 1
        upward = not upward
        col -= 2

    best_grid: list[list[int]] | None = None
    best_score = 1 << 30
    for mask_id in range(8):
        candidate = [
            [
                base[r][c] if reserved[r][c] else (base[r][c] ^ (1 if _mask_bit(mask_id, r, c) else 0))
                for c in range(size)
            ]
            for r in range(size)
        ]
        _apply_format(candidate, mask_id, version)
        score = _penalty(candidate)
        if score < best_score:
            best_score = score
            best_grid = candidate

    assert best_grid is not None
    return [[bool(cell) for cell in row] for row in best_grid]
