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
  public enum Group: String, CaseIterable, Sendable {
    case englishOnly
    case multilingual
  }

  public let id: String
  public let name: String
  public let sizeLabel: String
  public let detail: String
  public let filename: String
  public let group: Group

  public var language: String? { group == .englishOnly ? "en" : nil }

  public var subtitle: String { "\(sizeLabel) · \(detail)" }

  public var downloadURL: URL? {
    URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/\(filename)")
  }

  public static let defaultId = "base.en"

  public static let all: [WhisperModel] = [
    WhisperModel(
      id: "tiny.en", name: "Tiny", sizeLabel: "75 MB", detail: "Fastest, lower accuracy",
      filename: "ggml-tiny.en.bin", group: .englishOnly),
    WhisperModel(
      id: "base.en", name: "Base", sizeLabel: "142 MB", detail: "Fast, good accuracy",
      filename: "ggml-base.en.bin", group: .englishOnly),
    WhisperModel(
      id: "small.en", name: "Small", sizeLabel: "466 MB", detail: "Slower, great accuracy",
      filename: "ggml-small.en.bin", group: .englishOnly),
    WhisperModel(
      id: "tiny", name: "Tiny", sizeLabel: "75 MB", detail: "Fastest, lower accuracy",
      filename: "ggml-tiny.bin", group: .multilingual),
    WhisperModel(
      id: "base", name: "Base", sizeLabel: "142 MB", detail: "Fast, good accuracy",
      filename: "ggml-base.bin", group: .multilingual),
    WhisperModel(
      id: "small", name: "Small", sizeLabel: "466 MB", detail: "Slower, great accuracy",
      filename: "ggml-small.bin", group: .multilingual),
    WhisperModel(
      id: "large-v3-turbo", name: "Turbo", sizeLabel: "1.6 GB", detail: "Highest accuracy",
      filename: "ggml-large-v3-turbo.bin", group: .multilingual),
  ]

  public static func models(in group: Group) -> [WhisperModel] {
    all.filter { $0.group == group }
  }

  public static func find(_ id: String) -> WhisperModel? {
    all.first { $0.id == id }
  }

  /// Picks the preferred installed model, or falls back to the first installed model in catalog order.
  public static func resolve(preferred: String, installed: Set<String>) -> WhisperModel? {
    if installed.contains(preferred), let match = find(preferred) { return match }

    return all.first { installed.contains($0.id) }
  }
}
