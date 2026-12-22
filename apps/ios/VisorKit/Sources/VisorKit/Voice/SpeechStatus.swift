import Foundation

public struct SpeechStatus: Decodable, Sendable, Hashable {
  public struct Dictation: Decodable, Sendable, Hashable {
    public enum ModelState: String, Sendable { case downloaded, downloading, missing }

    public let model: String
    public let state: String
    let installed: [String]
    let installing: [String]

    public var available: Bool { state != "unavailable" }
    public var downloading: Bool { !installing.isEmpty }

    public func state(of model: String) -> ModelState {
      if installed.contains(model) { return .downloaded }

      return installing.contains(model) ? .downloading : .missing
    }
  }

  public let speaking: Bool
  public let voice: String
  public let voices: [SpeechVoice]
  public let dictation: Dictation
  public let missing: [String]

  public static var downloadPoll: Duration { .milliseconds(Contract.shared.dictation.installPollMs) }
}

public struct SpeechWords: Decodable, Sendable {
  public struct ListenAbout: Decodable, Sendable {
    public let everywhere: String
    public let command: String
    public let here: String
  }

  public static var shared: SpeechWords { Contract.shared.speechWords }

  public let about: String
  public let voice: String
  let voiceDownload: String
  public let dictation: String
  let models: [String: String]
  public let listen: String
  public let listenAbout: ListenAbout
  public let setup: String
  public let setupAbout: String

  public func download(_ voice: SpeechVoice) -> String { voiceDownload.replacing("{name}", with: voice.name) }

  public func model(_ state: SpeechStatus.Dictation.ModelState) -> String { models[state.rawValue] ?? "" }
}

extension VisorClient {
  public func speechStatus() async throws -> SpeechStatus { try await get("/api/speech") }

  public func chooseDictation(_ model: String) async throws {
    try await send("/api/speech/dictation", ["model": model])
  }

  public func downloadDictation(_ model: String) async throws -> SpeechStatus {
    try await post("/api/speech/dictation/install", ["model": model])
  }

  public func listen(_ enabled: Bool) async throws { try await send("/api/speech/listen", ["enabled": enabled]) }
}
