import Foundation

extension VisorClient {
  /// A voice clip's sound.
  public func voiceClipAudio(_ id: String) async throws -> Data {
    try await download("/api/speech/clips/\(Self.escape(id))/audio")
  }
}
