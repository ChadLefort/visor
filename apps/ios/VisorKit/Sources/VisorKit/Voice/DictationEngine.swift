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
  public let sha256: String
  public let group: Group

  public var language: String? { group == .englishOnly ? "en" : nil }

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
      sha256: "921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f", group: .englishOnly),
    WhisperModel(
      id: "base.en", name: "Base", sizeLabel: "142 MB", detail: "Fast, good accuracy",
      filename: "ggml-base.en.bin",
      sha256: "a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002", group: .englishOnly),
    WhisperModel(
      id: "small.en", name: "Small", sizeLabel: "466 MB", detail: "Slower, great accuracy",
      filename: "ggml-small.en.bin",
      sha256: "c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d", group: .englishOnly),
    WhisperModel(
      id: "tiny", name: "Tiny", sizeLabel: "75 MB", detail: "Fastest, lower accuracy",
      filename: "ggml-tiny.bin",
      sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21", group: .multilingual),
    WhisperModel(
      id: "base", name: "Base", sizeLabel: "142 MB", detail: "Fast, good accuracy",
      filename: "ggml-base.bin",
      sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe", group: .multilingual),
    WhisperModel(
      id: "small", name: "Small", sizeLabel: "466 MB", detail: "Slower, great accuracy",
      filename: "ggml-small.bin",
      sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b", group: .multilingual),
    WhisperModel(
      id: "large-v3-turbo", name: "Turbo", sizeLabel: "1.6 GB", detail: "Highest accuracy",
      filename: "ggml-large-v3-turbo.bin",
      sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69", group: .multilingual),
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
