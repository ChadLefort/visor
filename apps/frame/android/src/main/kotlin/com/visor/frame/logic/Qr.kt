package com.visor.frame.logic

/** Dark modules, row by row, without the quiet zone: `size` by `size`. */
class QrCode(val version: Int, val mask: Int, val size: Int, val dark: BooleanArray) {
  fun at(x: Int, y: Int) = dark[y * size + x]
}

/**
 * A QR code of a link's address, for a phone to read off the frame: byte mode (UTF-8), error
 * correction level M, which survives a photo taken at an angle or in glare without making the code
 * much denser, the smallest version from 1 to 40 that holds it, and the mask with the lowest
 * penalty, as ISO/IEC 18004 sets them out. An address past version 40's 2,331 bytes has no code.
 *
 * The web frame's `today/qr.ts` is the same encoder, line for line; both are tested against
 * `today/qr-cases.ts`, which `tools/generate.ts` writes as [com.visor.frame.generated.FrameQrCases].
 */
object Qr {
  /** The four modules of light ground a reader needs around the code. */
  const val QUIET_ZONE = 4

  // Level M, by version from 1: error correction codewords per block, and blocks.
  private val ECC_PER_BLOCK = intArrayOf(
    10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  )

  private val BLOCKS = intArrayOf(
    1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26,
    28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  )

  /** Level M's two format bits. */
  private const val LEVEL_M = 0

  private const val MAX_VERSION = 40

  // The penalty rules' weights.
  private const val N1 = 3
  private const val N2 = 3
  private const val N3 = 40
  private const val N4 = 10

  /** UTF-8, a lone surrogate as U+FFFD, as both frames write it. */
  fun utf8(text: String): IntArray {
    val bytes = ArrayList<Int>(text.length)
    var at = 0
    while (at < text.length) {
      var code = text[at].code
      val next = if (at + 1 < text.length) text[at + 1].code else -1
      if (code in 0xd800..0xdbff && next in 0xdc00..0xdfff) {
        code = 0x10000 + ((code - 0xd800) shl 10) + (next - 0xdc00)
        at++
      } else if (code in 0xd800..0xdfff) {
        code = 0xfffd
      }
      when {
        code < 0x80 -> bytes.add(code)
        code < 0x800 -> {
          bytes.add(0xc0 or (code shr 6))
          bytes.add(0x80 or (code and 0x3f))
        }
        code < 0x10000 -> {
          bytes.add(0xe0 or (code shr 12))
          bytes.add(0x80 or ((code shr 6) and 0x3f))
          bytes.add(0x80 or (code and 0x3f))
        }
        else -> {
          bytes.add(0xf0 or (code shr 18))
          bytes.add(0x80 or ((code shr 12) and 0x3f))
          bytes.add(0x80 or ((code shr 6) and 0x3f))
          bytes.add(0x80 or (code and 0x3f))
        }
      }
      at++
    }
    return bytes.toIntArray()
  }

  /** The modules a version has for data and error correction, outside every function pattern. */
  private fun rawModules(version: Int): Int {
    var modules = (16 * version + 128) * version + 64
    if (version >= 2) {
      val aligns = version / 7 + 2
      modules -= (25 * aligns - 10) * aligns - 55
      if (version >= 7) modules -= 36
    }
    return modules
  }

  /** The data codewords a version holds at level M. */
  fun dataCodewords(version: Int) = rawModules(version) / 8 - ECC_PER_BLOCK[version - 1] * BLOCKS[version - 1]

  private fun countBits(version: Int) = if (version < 10) 8 else 16

  /** The most bytes a version holds in byte mode at level M. */
  fun byteCapacity(version: Int) = (dataCodewords(version) * 8 - 4 - countBits(version)) / 8

  /** Where a version's alignment patterns' centers sit along each side. */
  fun alignmentPositions(version: Int): List<Int> {
    if (version == 1) return emptyList()
    val count = version / 7 + 2
    val size = version * 4 + 17
    val step = if (version == 32) 26 else (version * 4 + count * 2 + 1) / (count * 2 - 2) * 2
    val positions = arrayListOf(6)
    var at = size - 7
    while (positions.size < count) {
      positions.add(1, at)
      at -= step
    }
    return positions
  }

  // Reed-Solomon over GF(256) with the polynomial 0x11D, as the specification's.

  private fun multiply(x: Int, y: Int): Int {
    var product = 0
    for (bit in 7 downTo 0) {
      product = (product shl 1) xor ((product ushr 7) * 0x11d)
      product = product xor (((y ushr bit) and 1) * x)
    }
    return product
  }

  private fun divisor(degree: Int): IntArray {
    val result = IntArray(degree)
    result[degree - 1] = 1
    var root = 1
    repeat(degree) {
      for (at in 0 until degree) {
        result[at] = multiply(result[at], root)
        if (at + 1 < degree) result[at] = result[at] xor result[at + 1]
      }
      root = multiply(root, 0x02)
    }
    return result
  }

  /** A block's error correction codewords. */
  fun errorCodewords(data: IntArray, degree: Int): IntArray {
    val by = divisor(degree)
    val result = IntArray(degree)
    for (byte in data) {
      val factor = byte xor result[0]
      System.arraycopy(result, 1, result, 0, degree - 1)
      result[degree - 1] = 0
      for (at in 0 until degree) result[at] = result[at] xor multiply(by[at], factor)
    }
    return result
  }

  /** The data codewords: mode, count, the bytes, the terminator and padding. */
  private fun dataOf(bytes: IntArray, version: Int): IntArray {
    val capacity = dataCodewords(version) * 8
    val bits = ArrayList<Int>(capacity)
    fun put(value: Int, length: Int) {
      for (bit in length - 1 downTo 0) bits.add((value ushr bit) and 1)
    }
    put(0b0100, 4)
    put(bytes.size, countBits(version))
    for (byte in bytes) put(byte, 8)
    put(0, minOf(4, capacity - bits.size))
    put(0, (8 - bits.size % 8) % 8)
    var pad = 0xec
    while (bits.size < capacity) {
      put(pad, 8)
      pad = pad xor (0xec xor 0x11)
    }
    return IntArray(bits.size / 8) { codeword -> (0 until 8).fold(0) { byte, bit -> (byte shl 1) or bits[codeword * 8 + bit] } }
  }

  /** The data split into blocks, each with its error correction, interleaved as they're placed. */
  private fun interleave(data: IntArray, version: Int): IntArray {
    val count = BLOCKS[version - 1]
    val ecc = ECC_PER_BLOCK[version - 1]
    val raw = rawModules(version) / 8
    val short = count - raw % count
    val shortLength = raw / count
    val blocks = ArrayList<IntArray>(count)
    var at = 0
    for (block in 0 until count) {
      val length = shortLength - ecc + if (block < short) 0 else 1
      val part = data.copyOfRange(at, at + length)
      at += length
      // A short block gets a gap so every block lines up for interleaving.
      blocks.add(part + (if (block < short) intArrayOf(-1) else IntArray(0)) + errorCodewords(part, ecc))
    }
    val result = ArrayList<Int>(raw)
    for (column in 0..shortLength) {
      for (block in blocks) {
        val codeword = block.getOrNull(column)
        if (codeword != null && codeword >= 0) result.add(codeword)
      }
    }
    return result.toIntArray()
  }

  /** The 15 format bits for level M and a mask, with their BCH code, masked. */
  fun formatBits(mask: Int): Int {
    val data = (LEVEL_M shl 3) or mask
    var remainder = data
    repeat(10) { remainder = (remainder shl 1) xor ((remainder ushr 9) * 0x537) }
    return ((data shl 10) or remainder) xor 0x5412
  }

  /** The 18 version bits from version 7, with their BCH code. */
  fun versionBits(version: Int): Int {
    var remainder = version
    repeat(12) { remainder = (remainder shl 1) xor ((remainder ushr 11) * 0x1f25) }
    return (version shl 12) or remainder
  }

  /** A code being drawn: its modules and which of them belong to function patterns. */
  private class Grid(val size: Int) {
    val dark = BooleanArray(size * size)
    val fixed = BooleanArray(size * size)

    fun set(x: Int, y: Int, value: Boolean) {
      dark[y * size + x] = value
      fixed[y * size + x] = true
    }

    fun at(x: Int, y: Int) = dark[y * size + x]
  }

  private fun drawFinder(grid: Grid, cx: Int, cy: Int) {
    for (dy in -4..4) {
      for (dx in -4..4) {
        val x = cx + dx
        val y = cy + dy
        val distance = maxOf(Math.abs(dx), Math.abs(dy))
        if (x in 0 until grid.size && y in 0 until grid.size) grid.set(x, y, distance != 2 && distance != 4)
      }
    }
  }

  private fun drawFormat(grid: Grid, mask: Int) {
    val bits = formatBits(mask)
    fun bit(at: Int) = ((bits ushr at) and 1) == 1
    val size = grid.size
    // Around the top left finder.
    for (at in 0..5) grid.set(8, at, bit(at))
    grid.set(8, 7, bit(6))
    grid.set(8, 8, bit(7))
    grid.set(7, 8, bit(8))
    for (at in 9 until 15) grid.set(14 - at, 8, bit(at))
    // Again by the other two.
    for (at in 0 until 8) grid.set(size - 1 - at, 8, bit(at))
    for (at in 8 until 15) grid.set(8, size - 15 + at, bit(at))
    grid.set(8, size - 8, true)
  }

  private fun drawVersion(grid: Grid, version: Int) {
    if (version < 7) return
    val bits = versionBits(version)
    for (at in 0 until 18) {
      val dark = ((bits ushr at) and 1) == 1
      val a = grid.size - 11 + at % 3
      val b = at / 3
      grid.set(a, b, dark)
      grid.set(b, a, dark)
    }
  }

  private fun drawFunctions(grid: Grid, version: Int) {
    val size = grid.size
    for (at in 0 until size) {
      grid.set(6, at, at % 2 == 0)
      grid.set(at, 6, at % 2 == 0)
    }
    drawFinder(grid, 3, 3)
    drawFinder(grid, size - 4, 3)
    drawFinder(grid, 3, size - 4)
    val positions = alignmentPositions(version)
    val last = positions.size - 1
    for ((row, y) in positions.withIndex()) {
      for ((column, x) in positions.withIndex()) {
        // Not where a finder is.
        if ((row == 0 && column == 0) || (row == 0 && column == last) || (row == last && column == 0)) continue
        for (dy in -2..2) for (dx in -2..2) grid.set(x + dx, y + dy, maxOf(Math.abs(dx), Math.abs(dy)) != 1)
      }
    }
    // Reserved for now; drawn for real once the mask is chosen.
    drawFormat(grid, 0)
    drawVersion(grid, version)
  }

  /** The codewords up and down the columns in pairs, right to left, round the function patterns. */
  private fun drawCodewords(grid: Grid, codewords: IntArray) {
    val size = grid.size
    var bit = 0
    var right = size - 1
    while (right >= 1) {
      if (right == 6) right = 5
      for (step in 0 until size) {
        for (side in 0 until 2) {
          val x = right - side
          val upward = ((right + 1) and 2) == 0
          val y = if (upward) size - 1 - step else step
          if (grid.fixed[y * size + x] || bit >= codewords.size * 8) continue
          grid.dark[y * size + x] = ((codewords[bit ushr 3] ushr (7 - (bit and 7))) and 1) == 1
          bit++
        }
      }
      right -= 2
    }
  }

  private fun flips(mask: Int, x: Int, y: Int) = when (mask) {
    0 -> (x + y) % 2 == 0
    1 -> y % 2 == 0
    2 -> x % 3 == 0
    3 -> (x + y) % 3 == 0
    4 -> (x / 3 + y / 2) % 2 == 0
    5 -> (x * y) % 2 + (x * y) % 3 == 0
    6 -> ((x * y) % 2 + (x * y) % 3) % 2 == 0
    else -> ((x + y) % 2 + (x * y) % 3) % 2 == 0
  }

  private fun applyMask(grid: Grid, mask: Int) {
    for (y in 0 until grid.size) {
      for (x in 0 until grid.size) {
        val at = y * grid.size + x
        if (!grid.fixed[at] && flips(mask, x, y)) grid.dark[at] = !grid.dark[at]
      }
    }
  }

  /** Finder-like runs, 1:1:3:1:1 with four light either side, in the last seven runs of a line. */
  private fun finderLike(runs: IntArray): Int {
    val a = runs[1]
    val core = a > 0 && runs[2] == a && runs[3] == a * 3 && runs[4] == a && runs[5] == a
    return (if (core && runs[0] >= a * 4 && runs[6] >= a) 1 else 0) + (if (core && runs[6] >= a * 4 && runs[0] >= a) 1 else 0)
  }

  /** One row or column's penalty: runs of five or more, and finder-like patterns. */
  private fun linePenalty(size: Int, darkAt: (Int) -> Boolean): Int {
    // The newest run first; the light margin counts as part of the runs at either end.
    val runs = IntArray(7)
    fun end(length: Int) {
      val first = runs[0]
      System.arraycopy(runs, 0, runs, 1, 6)
      runs[0] = if (first == 0) length + size else length
    }
    var penalty = 0
    var color = false
    var length = 0
    for (at in 0 until size) {
      if (darkAt(at) == color) {
        length++
        if (length == 5) penalty += N1 else if (length > 5) penalty++
      } else {
        end(length)
        if (!color) penalty += finderLike(runs) * N3
        color = darkAt(at)
        length = 1
      }
    }
    if (color) {
      end(length)
      length = 0
    }
    end(length + size)
    return penalty + finderLike(runs) * N3
  }

  private fun penaltyOf(grid: Grid): Int {
    val size = grid.size
    var penalty = 0
    for (at in 0 until size) {
      penalty += linePenalty(size) { grid.at(it, at) }
      penalty += linePenalty(size) { grid.at(at, it) }
    }
    for (y in 0 until size - 1) {
      for (x in 0 until size - 1) {
        val color = grid.at(x, y)
        if (color == grid.at(x + 1, y) && color == grid.at(x, y + 1) && color == grid.at(x + 1, y + 1)) penalty += N2
      }
    }
    val dark = grid.dark.count { it }
    val total = size * size
    return penalty + ((Math.abs(dark * 20 - total * 10) + total - 1) / total - 1) * N4
  }

  /** The smallest version that holds `count` bytes, or null past version 40. */
  fun versionFor(count: Int): Int? = (1..MAX_VERSION).firstOrNull { byteCapacity(it) >= count }

  /** `text` as a QR code, or null when it's too long for one. */
  fun encode(text: String): QrCode? {
    val bytes = utf8(text)
    val version = versionFor(bytes.size) ?: return null
    val grid = Grid(version * 4 + 17)
    drawFunctions(grid, version)
    drawCodewords(grid, interleave(dataOf(bytes, version), version))
    var best = 0
    var lowest = Int.MAX_VALUE
    for (mask in 0 until 8) {
      applyMask(grid, mask)
      drawFormat(grid, mask)
      val penalty = penaltyOf(grid)
      if (penalty < lowest) {
        best = mask
        lowest = penalty
      }
      applyMask(grid, mask)
    }
    applyMask(grid, best)
    drawFormat(grid, best)
    return QrCode(version, best, grid.size, grid.dark)
  }

  /** The modules as rows of 1s and 0s, which the shared cases compare. */
  fun describe(code: QrCode): String =
    (0 until code.size).joinToString("\n") { y -> (0 until code.size).joinToString("") { x -> if (code.at(x, y)) "1" else "0" } }
}
