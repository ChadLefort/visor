import Foundation

public enum MediaKind: String, Sendable, CaseIterable {
  case image, video, audio, document

  public init(name: String) {
    let ext = (name as NSString).pathExtension.lowercased()

    self = Self.allCases.first { Contract.shared.media[$0.rawValue]?.contains(ext) == true } ?? .document
  }
}

extension MediaKind {
  public static func clock(_ seconds: Double) -> String {
    let total = seconds.isFinite ? max(0, Int(seconds.rounded())) : 0
    let (hours, minutes, rest) = (total / 3600, total % 3600 / 60, total % 60)

    return hours > 0
      ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
  }
}

extension UploadedFile.Listed {
  public var kind: MediaKind { MediaKind(name: name) }

  public var source: String { "/api/uploads/\(id)" }
}

extension ImageAttachment {
  public var bytes: Data? { data.flatMap { Data(base64Encoded: $0) } }
}

/// Where the server serves a picture a reply's Markdown points at on this machine, as
/// `localImagePath` in `packages/shared/src/images/local-images.ts` reads it. Anything else, like a
/// picture on another site, isn't loaded.
public enum LocalImage {
  public static func source(_ src: String) -> String? {
    path(src).map { VisorClient.path(Contract.shared.imagePaths.local, ["path": $0]) }
  }

  static func path(_ src: String) -> String? {
    let path = src.hasPrefix("file://") ? String(src.dropFirst("file://".count)) : src

    guard path.hasPrefix("/"), !path.hasPrefix("//"), MediaKind(name: path) == .image else { return nil }

    return decodeURI(path) ?? path
  }

  // oxlint-disable-next-line visor/comments -- matches JavaScript decodeURI semantics
  // As JavaScript's decodeURI reads it: an escape for a character that means something in an address,
  // like %23 or %3F, stays as written, and a malformed escape or broken UTF-8 fails the whole path.
  private static func decodeURI(_ text: String) -> String? {
    let kept = Set(";/?:@&=+$,#".utf8)
    let bytes = Array(text.utf8)
    var decoded: [UInt8] = []
    var run: [UInt8] = []
    var index = 0

    func endRun() -> Bool {
      guard !run.isEmpty else { return true }
      guard String(bytes: run, encoding: .utf8) != nil else { return false }

      decoded += run
      run = []

      return true
    }

    func digit(_ byte: UInt8) -> Int? { Character(Unicode.Scalar(byte)).hexDigitValue }

    while index < bytes.count {
      guard bytes[index] == UInt8(ascii: "%") else {
        guard endRun() else { return nil }

        decoded.append(bytes[index])
        index += 1

        continue
      }

      guard index + 2 < bytes.count, let high = digit(bytes[index + 1]), let low = digit(bytes[index + 2]) else {
        return nil
      }

      let byte = UInt8(high * 16 + low)

      if byte >= 0x80 {
        run.append(byte)
      } else {
        guard endRun() else { return nil }

        decoded += kept.contains(byte) ? Array(bytes[index...index + 2]) : [byte]
      }

      index += 3
    }

    return endRun() ? String(decoding: decoded, as: UTF8.self) : nil
  }
}

public struct VoiceNote: Sendable, Hashable {
  public let clip: String
  public let words: String

  public init?(_ text: String) {
    guard
      let marker = Contract.regex(Contract.shared.voiceMarker), let match = text.firstMatch(of: marker),
      let clip = match.output[1].substring
    else { return nil }

    self.clip = String(clip)
    words = String(text[..<match.range.lowerBound]).replacing(/^🎙️\s*/, with: "")
      .trimmingCharacters(in: .whitespacesAndNewlines)
  }
}

/// A voice clip's length and its loudness over time, 256 steps as base64.
public struct VoiceClip: Decodable, Sendable, Hashable {
  public let id: String
  public let seconds: Double
  public let waveform: String

  public init(id: String, seconds: Double, waveform: String) {
    self.id = id
    self.seconds = seconds
    self.waveform = waveform
  }

  public func bars(_ count: Int) -> [Double] {
    let steps = [UInt8](Data(base64Encoded: waveform) ?? Data())

    guard !steps.isEmpty else { return Array(repeating: 0.12, count: count) }

    let bars = (0..<count).map { bar in
      steps[(bar * steps.count / count)..<max((bar + 1) * steps.count / count, bar * steps.count / count + 1)]
        .max().map(Double.init) ?? 0
    }
    let loudest = max(1, bars.max() ?? 1)

    return bars.map { max(0.12, $0 / loudest) }
  }

}

public struct SpeechVoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let description: String
  public let sample: String?
  public let installed: Bool?
}

public enum AvatarSource: String, Sendable {
  case jira, github, git
}

extension VisorClient {
  public func askVoice(_ text: String) async throws -> String {
    nonisolated struct Answer: Decodable { let speech: String }

    return try await post("/api/voice/ask", ["text": text], as: Answer.self).speech
  }

  public func voiceClip(_ id: String) async throws -> VoiceClip {
    try await get("/api/speech/clips/\(Self.escape(id))")
  }

  public func voiceClipAudio(_ id: String) async throws -> Data {
    try await download("/api/speech/clips/\(Self.escape(id))/audio")
  }

  public func speak(_ text: String, as voice: String? = nil) async throws -> VoiceClip {
    var spoken = ["text": text]

    spoken["voice"] = voice

    return try await post("/api/speech/speak", spoken)
  }

  public func voices() async throws -> [SpeechVoice] {
    nonisolated struct Status: Decodable { let voices: [SpeechVoice] }

    return try await get("/api/speech", as: Status.self).voices
  }

  public func chooseVoice(_ id: String) async throws { try await send("/api/speech/voice", ["voice": id]) }

  public static func avatarPath(_ source: AvatarSource, _ photo: String) -> String {
    source == .git ? photo : path("/api/\(source.rawValue)/avatar", ["u": photo])
  }
}
