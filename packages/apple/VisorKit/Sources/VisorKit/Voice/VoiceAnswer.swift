import Foundation

public struct VoiceAnswer: Decodable, Sendable, Hashable {
  public let speech: String
  public let listen: Bool

  public init(speech: String, listen: Bool) {
    self.speech = speech
    self.listen = listen
  }
}

extension VisorClient {
  /// The server says nothing until the reply is whole or its own time is up, so this waits a little longer.
  public func answerVoice(_ text: String) async throws -> VoiceAnswer {
    try await post("/api/voice/ask", ["text": text], timeout: Contract.shared.voiceReplyMs / 1000 + 10)
  }
}
