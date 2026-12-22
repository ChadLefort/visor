import Foundation

public enum RfbError: Error, LocalizedError, Equatable, Sendable {
  case invalidVersion(String)
  case unsupportedVersion(major: Int, minor: Int)
  case unsupportedSecurity([UInt8])
  case authenticationFailed(String)
  case invalidPixelFormat
  case invalidServerMessage(UInt8)
  case unsupportedEncoding(Int32)
  case connectionClosed
  case connectionFailed(String)

  public var errorDescription: String? {
    switch self {
    case .invalidVersion(let raw):
      "Unexpected VNC server greeting: \(raw)"
    case .unsupportedVersion(let major, let minor):
      "Unsupported RFB protocol version \(major).\(minor)."
    case .unsupportedSecurity:
      "The VNC server does not offer VNC authentication."
    case .authenticationFailed(let reason):
      reason.isEmpty ? "VNC authentication failed." : reason
    case .invalidPixelFormat:
      "Invalid pixel format from VNC server."
    case .invalidServerMessage(let type):
      "Unexpected VNC message type \(type)."
    case .unsupportedEncoding(let encoding):
      "Unsupported VNC rectangle encoding \(encoding)."
    case .connectionClosed:
      "The VNC connection closed."
    case .connectionFailed(let message):
      message
    }
  }
}

public struct RfbPixelFormat: Equatable, Sendable {
  public let bitsPerPixel: UInt8
  public let depth: UInt8
  public let bigEndian: Bool
  public let trueColor: Bool
  public let redMax: UInt16
  public let greenMax: UInt16
  public let blueMax: UInt16
  public let redShift: UInt8
  public let greenShift: UInt8
  public let blueShift: UInt8

  public static let bgra32 = RfbPixelFormat(
    bitsPerPixel: 32, depth: 24, bigEndian: false, trueColor: true,
    redMax: 255, greenMax: 255, blueMax: 255,
    redShift: 16, greenShift: 8, blueShift: 0
  )

  public init(
    bitsPerPixel: UInt8, depth: UInt8, bigEndian: Bool, trueColor: Bool,
    redMax: UInt16, greenMax: UInt16, blueMax: UInt16,
    redShift: UInt8, greenShift: UInt8, blueShift: UInt8
  ) {
    self.bitsPerPixel = bitsPerPixel
    self.depth = depth
    self.bigEndian = bigEndian
    self.trueColor = trueColor
    self.redMax = redMax
    self.greenMax = greenMax
    self.blueMax = blueMax
    self.redShift = redShift
    self.greenShift = greenShift
    self.blueShift = blueShift
  }

  public var encoded: Data {
    var data = Data(capacity: 16)
    data.append(bitsPerPixel)
    data.append(depth)
    data.append(bigEndian ? 1 : 0)
    data.append(trueColor ? 1 : 0)
    data.appendBigEndian(redMax)
    data.appendBigEndian(greenMax)
    data.appendBigEndian(blueMax)
    data.append(redShift)
    data.append(greenShift)
    data.append(blueShift)
    data.append(contentsOf: [0, 0, 0])
    return data
  }

  public static func decode(from data: Data, offset: Int) -> RfbPixelFormat? {
    guard offset + 16 <= data.count else { return nil }

    let base = data.startIndex + offset
    return RfbPixelFormat(
      bitsPerPixel: data[base],
      depth: data[base + 1],
      bigEndian: data[base + 2] != 0,
      trueColor: data[base + 3] != 0,
      redMax: data.readUInt16BigEndian(at: offset + 4),
      greenMax: data.readUInt16BigEndian(at: offset + 6),
      blueMax: data.readUInt16BigEndian(at: offset + 8),
      redShift: data[base + 10],
      greenShift: data[base + 11],
      blueShift: data[base + 12]
    )
  }
}

public struct RfbServerInit: Equatable, Sendable {
  public let width: Int
  public let height: Int
  public let pixelFormat: RfbPixelFormat
  public let name: String

  public init(width: Int, height: Int, pixelFormat: RfbPixelFormat, name: String) {
    self.width = width
    self.height = height
    self.pixelFormat = pixelFormat
    self.name = name
  }
}

public struct RfbRect: Equatable, Sendable {
  public let x: Int
  public let y: Int
  public let width: Int
  public let height: Int

  public init(x: Int, y: Int, width: Int, height: Int) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }
}

public enum RfbEncoding: Int32, Equatable, Sendable {
  case raw = 0
  case copyRect = 1
  case desktopSize = -223
}

public enum RfbRectangle: Equatable, Sendable {
  case raw(RfbRect, Data)
  case copyRect(RfbRect, srcX: Int, srcY: Int)
  case desktopSize(width: Int, height: Int)
}

public enum RfbServerMessage: Equatable, Sendable {
  case framebufferUpdate([RfbRectangle])
  case setColourMapEntries
  case bell
  case serverCutText(String)
}

public enum RfbProtocol {
  public static let versionLength = 12
  public static let clientVersion = Data("RFB 003.008\n".utf8)
  public static let vncAuthSecurityType: UInt8 = 2

  public static func parseServerVersion(_ data: Data) throws -> (major: Int, minor: Int) {
    guard data.count == versionLength,
      let text = String(data: data, encoding: .ascii),
      text.hasPrefix("RFB "),
      text.hasSuffix("\n")
    else {
      throw RfbError.invalidVersion(String(data: data, encoding: .ascii) ?? "")
    }

    let body = text.dropFirst(4).dropLast(1)
    let parts = body.split(separator: ".", omittingEmptySubsequences: false)

    guard parts.count == 2,
      parts[0].count == 3, parts[1].count == 3,
      let major = Int(parts[0]), let minor = Int(parts[1])
    else {
      throw RfbError.invalidVersion(text)
    }

    guard major == 3, minor >= 8 else {
      throw RfbError.unsupportedVersion(major: major, minor: minor)
    }

    return (major, minor)
  }

  public static func parseServerInit(_ data: Data) throws -> (serverInit: RfbServerInit, consumed: Int)? {
    guard data.count >= 24 else { return nil }

    let width = Int(data.readUInt16BigEndian(at: 0))
    let height = Int(data.readUInt16BigEndian(at: 2))

    guard let pixelFormat = RfbPixelFormat.decode(from: data, offset: 4) else {
      throw RfbError.invalidPixelFormat
    }

    let nameLength = Int(data.readUInt32BigEndian(at: 20))
    let total = 24 + nameLength

    guard data.count >= total else { return nil }

    let start = data.startIndex + 24
    let nameData = data[start..<(start + nameLength)]
    let name = String(data: nameData, encoding: .utf8) ?? String(data: nameData, encoding: .isoLatin1) ?? ""

    return (RfbServerInit(width: width, height: height, pixelFormat: pixelFormat, name: name), total)
  }

  public static func encodeSetPixelFormat(_ format: RfbPixelFormat) -> Data {
    var data = Data(capacity: 20)
    data.append(contentsOf: [0, 0, 0, 0])
    data.append(format.encoded)
    return data
  }

  public static func encodeSetEncodings(_ encodings: [RfbEncoding]) -> Data {
    var data = Data(capacity: 4 + encodings.count * 4)
    data.append(contentsOf: [2, 0])
    data.appendBigEndian(UInt16(encodings.count))

    for encoding in encodings {
      data.appendBigEndian(UInt32(bitPattern: encoding.rawValue))
    }

    return data
  }

  public static func encodeFramebufferUpdateRequest(
    incremental: Bool, x: Int, y: Int, width: Int, height: Int
  ) -> Data {
    var data = Data(capacity: 10)
    data.append(3)
    data.append(incremental ? 1 : 0)
    data.appendBigEndian(UInt16(clamping: x))
    data.appendBigEndian(UInt16(clamping: y))
    data.appendBigEndian(UInt16(clamping: width))
    data.appendBigEndian(UInt16(clamping: height))
    return data
  }

  public static func encodeKeyEvent(down: Bool, keysym: UInt32) -> Data {
    var data = Data(capacity: 8)
    data.append(4)
    data.append(down ? 1 : 0)
    data.append(contentsOf: [0, 0])
    data.appendBigEndian(keysym)
    return data
  }

  public static func encodePointerEvent(buttons: UInt8, x: Int, y: Int) -> Data {
    var data = Data(capacity: 6)
    data.append(5)
    data.append(buttons)
    data.appendBigEndian(UInt16(clamping: x))
    data.appendBigEndian(UInt16(clamping: y))
    return data
  }

  public static func encodeClientCutText(_ text: String) -> Data {
    let encoded = text.data(using: .isoLatin1) ?? Data(text.utf8)
    var data = Data(capacity: 8 + encoded.count)
    data.append(contentsOf: [6, 0, 0, 0])
    data.appendBigEndian(UInt32(encoded.count))
    data.append(encoded)
    return data
  }

  public static func parseServerMessage(
    from buffer: Data, bytesPerPixel: Int = 4
  ) throws -> (message: RfbServerMessage, consumed: Int)? {
    guard !buffer.isEmpty else { return nil }

    let type = buffer[buffer.startIndex]

    switch type {
    case 0:
      return try parseFramebufferUpdate(from: buffer, bytesPerPixel: bytesPerPixel)
    case 1:
      return parseSetColourMapEntries(from: buffer)
    case 2:
      return (.bell, 1)
    case 3:
      return parseServerCutText(from: buffer)
    default:
      throw RfbError.invalidServerMessage(type)
    }
  }

  private static func parseFramebufferUpdate(
    from buffer: Data, bytesPerPixel: Int
  ) throws -> (message: RfbServerMessage, consumed: Int)? {
    guard buffer.count >= 4 else { return nil }

    let rectCount = Int(buffer.readUInt16BigEndian(at: 2))
    var cursor = 4
    var rectangles: [RfbRectangle] = []
    rectangles.reserveCapacity(rectCount)

    for _ in 0..<rectCount {
      guard cursor + 12 <= buffer.count else { return nil }

      let x = Int(buffer.readUInt16BigEndian(at: cursor))
      let y = Int(buffer.readUInt16BigEndian(at: cursor + 2))
      let width = Int(buffer.readUInt16BigEndian(at: cursor + 4))
      let height = Int(buffer.readUInt16BigEndian(at: cursor + 6))
      let encodingRaw = Int32(bitPattern: buffer.readUInt32BigEndian(at: cursor + 8))
      cursor += 12

      guard let encoding = RfbEncoding(rawValue: encodingRaw) else {
        throw RfbError.unsupportedEncoding(encodingRaw)
      }

      switch encoding {
      case .raw:
        let byteCount = width * height * bytesPerPixel
        guard cursor + byteCount <= buffer.count else { return nil }

        let start = buffer.startIndex + cursor
        let payload = Data(buffer[start..<(start + byteCount)])
        cursor += byteCount
        rectangles.append(.raw(RfbRect(x: x, y: y, width: width, height: height), payload))
      case .copyRect:
        guard cursor + 4 <= buffer.count else { return nil }

        let srcX = Int(buffer.readUInt16BigEndian(at: cursor))
        let srcY = Int(buffer.readUInt16BigEndian(at: cursor + 2))
        cursor += 4
        rectangles.append(.copyRect(RfbRect(x: x, y: y, width: width, height: height), srcX: srcX, srcY: srcY))
      case .desktopSize:
        rectangles.append(.desktopSize(width: width, height: height))
      }
    }

    return (.framebufferUpdate(rectangles), cursor)
  }

  private static func parseSetColourMapEntries(from buffer: Data) -> (message: RfbServerMessage, consumed: Int)? {
    guard buffer.count >= 6 else { return nil }

    let count = Int(buffer.readUInt16BigEndian(at: 4))
    let total = 6 + count * 6
    guard buffer.count >= total else { return nil }

    return (.setColourMapEntries, total)
  }

  private static func parseServerCutText(from buffer: Data) -> (message: RfbServerMessage, consumed: Int)? {
    guard buffer.count >= 8 else { return nil }

    let length = Int(buffer.readUInt32BigEndian(at: 4))
    let total = 8 + length
    guard buffer.count >= total else { return nil }

    let start = buffer.startIndex + 8
    let payload = buffer[start..<(start + length)]
    let text = String(data: payload, encoding: .isoLatin1) ?? String(data: payload, encoding: .utf8) ?? ""
    return (.serverCutText(text), total)
  }
}

extension Data {
  mutating func appendBigEndian(_ value: UInt16) {
    var be = value.bigEndian
    Swift.withUnsafeBytes(of: &be) { append(contentsOf: $0) }
  }

  mutating func appendBigEndian(_ value: UInt32) {
    var be = value.bigEndian
    Swift.withUnsafeBytes(of: &be) { append(contentsOf: $0) }
  }

  func readUInt16BigEndian(at offset: Int) -> UInt16 {
    let base = startIndex + offset
    return (UInt16(self[base]) << 8) | UInt16(self[base + 1])
  }

  func readUInt32BigEndian(at offset: Int) -> UInt32 {
    let base = startIndex + offset
    return (UInt32(self[base]) << 24)
      | (UInt32(self[base + 1]) << 16)
      | (UInt32(self[base + 2]) << 8)
      | UInt32(self[base + 3])
  }
}
