import Foundation

public enum DictationEngine: String, CaseIterable, Identifiable, Sendable {
  case apple
  case whisper

  public var id: String { rawValue }

  public var title: String {
    switch self {
    case .apple: "Apple"
    case .whisper: "Whisper"
    }
  }

  public var subtitle: String {
    switch self {
    case .apple: "iOS on-device, fast and private"
    case .whisper: "Local open-source dictation"
    }
  }

  public var transcribingLabel: String {
    switch self {
    case .apple: "Transcribing (Apple)..."
    case .whisper: "Transcribing (Whisper)..."
    }
  }
}

public struct WhisperModel: Identifiable, Hashable, Sendable {
  /// Every model is English only, the one language Visor speaks.
  public static let language = "en"

  public let id: String
  public let name: String
  public let sizeLabel: String
  public let detail: String
  public let filename: String
  public let sha256: String

  public var subtitle: String { "\(sizeLabel) · \(detail)" }

  public static let revision = "5359861c739e955e79d9a303bcbc70fb988958b1"

  public var downloadURL: URL? {
    URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/\(Self.revision)/\(filename)")
  }

  public static let defaultId = "base.en"

  public static let all: [WhisperModel] = [
    WhisperModel(
      id: "tiny.en", name: "Tiny", sizeLabel: "75 MB", detail: "Fastest, lower accuracy",
      filename: "ggml-tiny.en.bin",
      sha256: "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f"),
    WhisperModel(
      id: "base.en", name: "Base", sizeLabel: "142 MB", detail: "Fast, good accuracy",
      filename: "ggml-base.en.bin",
      sha256: "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002"),
    WhisperModel(
      id: "small.en", name: "Small", sizeLabel: "466 MB", detail: "Slower, great accuracy",
      filename: "ggml-small.en.bin",
      sha256: "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d"),
  ]

  public static func find(_ id: String) -> WhisperModel? {
    all.first { $0.id == id }
  }

  public static func resolve(preferred: String, installed: Set<String>) -> WhisperModel? {
    if installed.contains(preferred), let match = find(preferred) { return match }

    return all.first { installed.contains($0.id) }
  }
}
