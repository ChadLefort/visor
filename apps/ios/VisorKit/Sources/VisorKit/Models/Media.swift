import Foundation

/// Which of the app's viewers a file opens in, by its name, from the same lists as `mediaKind` in
/// `packages/shared/src/images/local-images.ts`.
public enum MediaKind: String, Sendable, CaseIterable {
  case image, video, audio, document

  public init(name: String) {
    let ext = (name as NSString).pathExtension.lowercased()

    self = Self.allCases.first { Contract.shared.media[$0.rawValue]?.contains(ext) == true } ?? .document
  }
}

extension MediaKind {
  /// A clip's length as a player writes it: "0:07", "12:30" or "1:02:03".
  public static func clock(_ seconds: Double) -> String {
    let total = seconds.isFinite ? max(0, Int(seconds.rounded())) : 0
    let (hours, minutes, rest) = (total / 3600, total % 3600 / 60, total % 60)

    return hours > 0
      ? String(format: "%d:%02d:%02d", hours, minutes, rest) : String(format: "%d:%02d", minutes, rest)
  }
}

extension UploadedFile.Listed {
  public var kind: MediaKind { MediaKind(name: name) }

  /// Where the server serves it.
  public var source: String { "/api/uploads/\(id)" }
}

extension ImageAttachment {
  public var bytes: Data? { Data(base64Encoded: data) }
}

/// Where the server serves a picture a reply's Markdown points at on this machine, as
/// `localImagePath` in `packages/shared/src/images/local-images.ts` reads it. Anything else, like a
/// picture on another site, isn't loaded.
public enum LocalImage {
  public static func source(_ src: String) -> String? {
    let path = src.hasPrefix("file://") ? String(src.dropFirst("file://".count)) : src

    guard path.hasPrefix("/"), !path.hasPrefix("//"), MediaKind(name: path) == .image else { return nil }

    return VisorClient.path("/api/local-image", ["path": path.removingPercentEncoding ?? path])
  }
}

/// A recording, or a note Visor said, with its words, as `parseVoiceMessage` in
/// `packages/shared/src/speech.ts` reads one from a message.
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

  /// The waveform squeezed into `count` bars, the loudest at full height, as the web draws it.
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

/// A voice Visor can speak in, from `GET /api/speech`.
public struct SpeechVoice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let description: String
}

/// Whose avatar route serves a person's photo. Git's pictures come as the path to load.
public enum AvatarSource: String, Sendable {
  case jira, github, git
}

extension VisorClient {
  /// Visor's spoken answer to what the owner said.
  public func askVoice(_ text: String) async throws -> String {
    nonisolated struct Answer: Decodable { let speech: String }

    return try await post("/api/voice/ask", ["text": text], as: Answer.self).speech
  }

  public func voiceClip(_ id: String) async throws -> VoiceClip {
    try await get("/api/speech/clips/\(Self.escape(id))")
  }

  /// A voice clip's sound.
  public func voiceClipAudio(_ id: String) async throws -> Data {
    try await download("/api/speech/clips/\(Self.escape(id))/audio")
  }

  /// Has Visor's voice say `text`, answering the clip, whose sound is at `voiceClipAudio`.
  public func speak(_ text: String) async throws -> VoiceClip { try await post("/api/speech/speak", ["text": text]) }

  public func voices() async throws -> [SpeechVoice] {
    nonisolated struct Status: Decodable { let voices: [SpeechVoice] }

    return try await get("/api/speech", as: Status.self).voices
  }

  public func chooseVoice(_ id: String) async throws { try await send("/api/speech/voice", ["voice": id]) }

  /// Where the server serves a person's photo from Jira or GitHub, through the signed-in session.
  public static func avatarPath(_ source: AvatarSource, _ photo: String) -> String {
    source == .git ? photo : path("/api/\(source.rawValue)/avatar", ["u": photo])
  }
}
