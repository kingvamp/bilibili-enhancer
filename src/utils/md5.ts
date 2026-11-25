/**
 * 标准 RFC 1321 MD5 哈希计算工具（UTF-8 编码，零外部依赖）。
 * 供 src/services/wbi.ts 计算 B 站 WBI 请求签名使用。
 */

const SHIFT_AMOUNTS: readonly number[] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

// RFC 1321 正弦常量表 T[i] = floor(2^32 * abs(sin(i + 1)))。
const SINE_CONSTANTS: readonly number[] = Array.from({ length: 64 }, (_, i) =>
    Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
);

/** 32 位无符号整数循环左移。 */
function rotateLeft(value: number, bits: number): number {
    return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

/** 按小端序将 32 位无符号整数编码为 8 位十六进制字符串。 */
function toLittleEndianHex(word: number): string {
    let hex = '';
    for (let shift = 0; shift < 32; shift += 8) {
        hex += ((word >>> shift) & 0xff).toString(16).padStart(2, '0');
    }
    return hex;
}

/** 计算 UTF-8 字符串的 32 位小写十六进制 MD5 摘要。 */
export function md5(input: string): string {
    const bytes = new TextEncoder().encode(input);
    const byteLen = bytes.length;
    // 填充到长度模 64 余 56，再追加 8 字节原始位长度。
    const paddedLen = (((byteLen + 8) >> 6) + 1) << 6;
    const buffer = new Uint8Array(paddedLen);
    buffer.set(bytes);
    buffer[byteLen] = 0x80;

    const view = new DataView(buffer.buffer);
    const bitLenLow = (byteLen << 3) >>> 0;
    const bitLenHigh = Math.floor(byteLen / 0x20000000) >>> 0;
    view.setUint32(paddedLen - 8, bitLenLow, true);
    view.setUint32(paddedLen - 4, bitLenHigh, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    const block = new Uint32Array(16);
    for (let offset = 0; offset < paddedLen; offset += 64) {
        for (let i = 0; i < 16; i++) {
            block[i] = view.getUint32(offset + i * 4, true);
        }

        let a = a0;
        let b = b0;
        let c = c0;
        let d = d0;

        for (let i = 0; i < 64; i++) {
            let f: number;
            let g: number;
            if (i < 16) {
                f = ((b & c) | (~b & d)) >>> 0;
                g = i;
            } else if (i < 32) {
                f = ((d & b) | (~d & c)) >>> 0;
                g = (5 * i + 1) % 16;
            } else if (i < 48) {
                f = (b ^ c ^ d) >>> 0;
                g = (3 * i + 5) % 16;
            } else {
                f = (c ^ (b | ~d)) >>> 0;
                g = (7 * i) % 16;
            }

            const nextD = d;
            d = c;
            c = b;
            const sum = (a + f + SINE_CONSTANTS[i] + block[g]) >>> 0;
            b = (b + rotateLeft(sum, SHIFT_AMOUNTS[i])) >>> 0;
            a = nextD;
        }

        a0 = (a0 + a) >>> 0;
        b0 = (b0 + b) >>> 0;
        c0 = (c0 + c) >>> 0;
        d0 = (d0 + d) >>> 0;
    }

    return toLittleEndianHex(a0) + toLittleEndianHex(b0) + toLittleEndianHex(c0) + toLittleEndianHex(d0);
}
