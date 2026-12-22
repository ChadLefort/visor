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
    case .apple: "\(Self.system) on-device, fast and private"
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

struct DictationRules: Decodable, Sendable {
  let revision: String
  let defaultModel: String
  let models: [WhisperModel]
  let installPollMs: Int
  let bars: Int
  let levelFloor: Float
  let turn: TurnRules

  struct TurnRules: Decodable, Sendable {
    let pauseSeconds: Double
    let maxSeconds: Double
  }
}

public struct WhisperModel: Identifiable, Hashable, Sendable, Decodable {
  public static let language = "en"

  public let id: String
  public let name: String
  public let sizeLabel: String
  public let detail: String
  public let filename: String
  public let sha256: String

  public var subtitle: String { "\(sizeLabel) · \(detail)" }

  public static var revision: String { Contract.shared.dictation.revision }

  public var downloadURL: URL? {
    URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/\(Self.revision)/\(filename)")
  }

  public static var defaultId: String { Contract.shared.dictation.defaultModel }

  public static var all: [WhisperModel] { Contract.shared.dictation.models }

  public static func find(_ id: String) -> WhisperModel? {
    all.first { $0.id == id }
  }

  public static func resolve(preferred: String, installed: Set<String>) -> WhisperModel? {
    if installed.contains(preferred), let match = find(preferred) { return match }

    return all.first { installed.contains($0.id) }
  }
}
