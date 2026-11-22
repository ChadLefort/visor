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

  public static func path(_ id: String) -> String { "/api/speech/clips/\(id)" }
}
