import CoreGraphics
import CoreMedia
import Foundation
import ImageIO

public struct Device: Decodable, Sendable, Hashable, Identifiable {
  public enum Platform: String, Decodable, Sendable, CaseIterable {
    case ios, android
  }

  public let id: String
  public let name: String
  public let platform: Platform
  public let version: String
  public let booted: Bool
}

public struct DeviceList: Decodable, Sendable {
  public struct Tool: Decodable, Sendable {
    public let path: String?
    public let problem: String?
  }

  public struct Hub: Decodable, Sendable {
    let version: String
    let running: Bool

    public var summary: String { "expo-device-hub \(version)\(running ? ", running" : "")" }
  }

  public struct Tools: Decodable, Sendable {
    public let xcode: Tool
    public let android: Tool
    public let hub: Hub
  }

  public let devices: [Device]
  public let tools: Tools

  public var missing: String { [tools.xcode.problem, tools.android.problem].compactMap(\.self).joined(separator: " ") }
}

public enum DeviceInput: Encodable, Sendable, Equatable {
  public enum TouchPhase: String, Encodable, Sendable { case begin, move, end }
  public enum KeyPhase: String, Encodable, Sendable { case down, up }
  public enum Button: String, Encodable, Sendable {
    case home
    case lock
    case appSwitcher = "app-switcher"
  }

  case touch(TouchPhase, x: Double, y: Double)
  case key(KeyPhase, code: String, key: String)
  case button(Button)
  case rotate

  public var isMove: Bool {
    if case .touch(.move, _, _) = self { return true }

    return false
  }

  private enum CodingKeys: String, CodingKey { case type, phase, x, y, code, key, button }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    switch self {
    case .touch(let phase, let x, let y):
      try container.encode("touch", forKey: .type)
      try container.encode(phase, forKey: .phase)
      try container.encode(min(max(x, 0), 1), forKey: .x)
      try container.encode(min(max(y, 0), 1), forKey: .y)
    case .key(let phase, let code, let key):
      try container.encode("key", forKey: .type)
      try container.encode(phase, forKey: .phase)
      try container.encode(code, forKey: .code)
      try container.encode(key, forKey: .key)
    case .button(let button):
      try container.encode("button", forKey: .type)
      try container.encode(button, forKey: .button)
    case .rotate:
      try container.encode("rotate", forKey: .type)
    }
  }
}

extension VisorClient {
  private static func devicePath(_ id: String, _ rest: String) -> String {
    "/api/devices/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? id)/\(rest)"
  }

  public func devices() async throws -> DeviceList { try await get("/api/devices") }

  // oxlint-disable-next-line visor/comments -- Android emulators take a new serial once booted
  /// An Android emulator changes the id it runs under on boot.
  public func bootDevice(_ id: String) async throws -> String {
    try await post(Self.devicePath(id, "boot"), as: DeviceID.self).id
  }

  public func shutDownDevice(_ id: String) async throws {
    try await send(Self.devicePath(id, "shutdown"))
  }

  public func sendDeviceInput(_ id: String, _ events: [DeviceInput]) async throws {
    try await send(Self.devicePath(id, "input"), DeviceInputBatch(events: events))
  }

  public func deviceScreenshot(_ id: String) async throws -> Data {
    try await download(Self.devicePath(id, "screenshot"))
  }

  public func deviceVideo(_ id: String) -> AsyncThrowingStream<Data?, any Error> {
    let call = Result {
      var request = try self.request(Self.devicePath(id, "video?format=h264"))

      // oxlint-disable-next-line visor/comments -- simulator video streams go silent while the screen is still
      // An idle simulator sends nothing for as long as its screen doesn't change.
      request.timeoutInterval = .infinity

      return request
    }
    let streams = streams
    let host = host

    return AsyncThrowingStream { continuation in
      let task = Task { @concurrent in
        do {
          let (bytes, response) = try await streams.bytes(for: call.get())

          guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            var body = Data()

            for try await byte in bytes.prefix(4096) { body.append(byte) }

            let message = (try? JSONDecoder().decode([String: String].self, from: body))?["error"]

            throw VisorError.answered((response as? HTTPURLResponse)?.statusCode ?? 0, message: message, host: host)
          }

          continuation.yield(nil)

          var length = 0
          var header = 0
          var record = Data()

          for try await byte in bytes {
            if header < 4 {
              length = length << 8 | Int(byte)
              header += 1

              if header == 4 { record.reserveCapacity(length) }
            } else {
              record.append(byte)
            }

            if header == 4, record.count == length {
              continuation.yield(record)
              record = Data()
              length = 0
              header = 0
            }
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }

      continuation.onTermination = { _ in task.cancel() }
    }
  }
}

nonisolated private struct DeviceID: Decodable { let id: String }

nonisolated private struct DeviceInputBatch: Encodable { let events: [DeviceInput] }

// oxlint-disable-next-line visor/comments -- serve-sim and the Android emulator frame H.264 differently
/// serve-sim sends tagged AVCC records for an iOS simulator; an Android emulator sends annex B access units,
/// some behind a SEMU header.
nonisolated public struct DeviceVideo {
  public enum Output {
    case size(CGSize)
    case frame(CMSampleBuffer)
    case seed(CGImage)
  }

  private let platform: Device.Platform
  private var format: CMVideoFormatDescription?
  // oxlint-disable-next-line visor/comments -- avcC lengthSizeMinusOne sets the NAL length prefix size
  /// How many bytes give each NAL unit's length, as the avcC record says.
  private var lengthSize = 4
  private var waitingForKey = true

  public init(platform: Device.Platform) {
    self.platform = platform
  }

  public mutating func read(_ record: Data) -> [Output] {
    switch platform {
    case .ios: readAVCC(record)
    case .android: readAnnexB(record)
    }
  }

  private mutating func readAVCC(_ record: Data) -> [Output] {
    guard let tag = record.first else { return [] }

    let payload = Data(record.dropFirst())

    switch tag {
    case 1:
      guard let (sps, pps) = Self.parameterSets(payload), payload.count > 4 else { return [] }

      lengthSize = Int(payload[payload.startIndex + 4] & 3) + 1

      return describe(Self.parameterFormat(sps, pps, lengthSize: lengthSize))
    case 2, 3: return frame(payload, key: tag == 2)
    case 4:
      return CGImageSourceCreateWithData(payload as CFData, nil)
        .flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
        .map { [.seed($0)] } ?? []
    default: return []
    }
  }

  private mutating func readAnnexB(_ record: Data) -> [Output] {
    var data = record
    var key: Bool?

    // oxlint-disable-next-line visor/comments -- Android emulator SEMU packet header format
    // SEMU wraps a packet in 16 bytes that say whether it holds a keyframe.
    if data.count > 16, data.prefix(4) == Data("SEMU".utf8), data[data.startIndex + 4] == 1 {
      key = data[data.startIndex + 5] & 1 == 1
      data = Data(data.dropFirst(16))
    }

    let units = Self.nalUnits(data)
    var sps: Data?
    var pps: Data?
    var picture = Data()
    var outputs: [Output] = []

    for unit in units {
      switch unit.first.map({ $0 & 0x1f }) {
      case 7: sps = unit
      case 8: pps = unit
      case 9: break
      default:
        var length = UInt32(unit.count).bigEndian

        picture.append(Data(bytes: &length, count: 4))
        picture.append(unit)
      }
    }

    if let sps, let pps { outputs += describe(Self.parameterFormat(sps, pps, lengthSize: 4)) }

    let isKey = key ?? units.contains { $0.first.map { $0 & 0x1f } == 5 }

    if !picture.isEmpty { outputs += frame(picture, key: isKey) }

    return outputs
  }

  private mutating func describe(_ next: CMVideoFormatDescription?) -> [Output] {
    guard let next else { return [] }

    let changed = format.map { !CMFormatDescriptionEqual($0, otherFormatDescription: next) } ?? true

    format = next

    guard changed else { return [] }

    waitingForKey = true

    let size = CMVideoFormatDescriptionGetDimensions(next)

    return [.size(CGSize(width: Int(size.width), height: Int(size.height)))]
  }

  private mutating func frame(_ avcc: Data, key: Bool) -> [Output] {
    guard let format, !(waitingForKey && !key) else { return [] }

    waitingForKey = false

    var block: CMBlockBuffer?
    let length = avcc.count

    guard
      CMBlockBufferCreateWithMemoryBlock(
        allocator: kCFAllocatorDefault, memoryBlock: nil, blockLength: length, blockAllocator: kCFAllocatorDefault,
        customBlockSource: nil, offsetToData: 0, dataLength: length, flags: kCMBlockBufferAssureMemoryNowFlag,
        blockBufferOut: &block) == noErr,
      let block,
      avcc.withUnsafeBytes({ bytes in
        bytes.baseAddress.map {
          CMBlockBufferReplaceDataBytes(with: $0, blockBuffer: block, offsetIntoDestination: 0, dataLength: length)
        }
      }) == noErr
    else { return [] }

    var sample: CMSampleBuffer?
    var size = length

    guard
      CMSampleBufferCreateReady(
        allocator: kCFAllocatorDefault, dataBuffer: block, formatDescription: format, sampleCount: 1,
        sampleTimingEntryCount: 0, sampleTimingArray: nil, sampleSizeEntryCount: 1, sampleSizeArray: &size,
        sampleBufferOut: &sample) == noErr,
      let sample
    else { return [] }

    return [.frame(sample)]
  }

  static func nalUnits(_ data: Data) -> [Data] {
    let bytes = [UInt8](data)
    var starts: [(code: Int, unit: Int)] = []
    var index = 0

    while index + 3 <= bytes.count {
      if bytes[index] == 0, bytes[index + 1] == 0, bytes[index + 2] == 1 {
        starts.append((index, index + 3))
        index += 3
      } else if index + 4 <= bytes.count, bytes[index] == 0, bytes[index + 1] == 0, bytes[index + 2] == 0,
        bytes[index + 3] == 1
      {
        starts.append((index, index + 4))
        index += 4
      } else {
        index += 1
      }
    }

    return starts.enumerated().compactMap { offset, start in
      let end = offset + 1 < starts.count ? starts[offset + 1].code : bytes.count

      return end > start.unit ? Data(bytes[start.unit..<end]) : nil
    }
  }

  private static func parameterSets(_ avcC: Data) -> (Data, Data)? {
    let bytes = [UInt8](avcC)

    guard bytes.count > 7 else { return nil }

    var index = 6
    let spsLength = Int(bytes[index]) << 8 | Int(bytes[index + 1])

    index += 2

    guard index + spsLength < bytes.count else { return nil }

    let sps = Data(bytes[index..<index + spsLength])

    index += spsLength + 1

    guard index + 2 <= bytes.count else { return nil }

    let ppsLength = Int(bytes[index]) << 8 | Int(bytes[index + 1])

    index += 2

    guard index + ppsLength <= bytes.count else { return nil }

    return (sps, Data(bytes[index..<index + ppsLength]))
  }

  private static func parameterFormat(_ sps: Data, _ pps: Data, lengthSize: Int) -> CMVideoFormatDescription? {
    var format: CMVideoFormatDescription?

    let status = sps.withUnsafeBytes { spsBytes in
      pps.withUnsafeBytes { ppsBytes in
        guard let spsBase = spsBytes.bindMemory(to: UInt8.self).baseAddress,
          let ppsBase = ppsBytes.bindMemory(to: UInt8.self).baseAddress
        else { return OSStatus(-1) }

        let pointers = [spsBase, ppsBase]
        let sizes = [sps.count, pps.count]

        return CMVideoFormatDescriptionCreateFromH264ParameterSets(
          allocator: kCFAllocatorDefault, parameterSetCount: 2, parameterSetPointers: pointers,
          parameterSetSizes: sizes, nalUnitHeaderLength: Int32(lengthSize), formatDescriptionOut: &format)
      }
    }

    return status == noErr ? format : nil
  }
}
