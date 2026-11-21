import AVFAudio
import Foundation
import VisorKit

/// One go at talking: the mic and Visor's voice for as long as it runs, when the owner's turn ends,
/// asking Visor and saying its answer. Sentinel, Ask Visor and dictation each run one, and stop it
/// when they're done, however they finish.
final class VoiceSession {
  enum Ending: Equatable {
    case said(String)
    case quiet
    case failed(String)
  }

  /// The owner hasn't let Visor use the microphone.
  struct MicrophoneOff: LocalizedError {
    var errorDescription: String? { "Visor needs the microphone. Turn it on in Settings, Visor." }
  }

  private let engine = VoiceEngine()

  /// Starts the mic, handing each change in what's heard and the mic's level to `hear`.
  func start(hear: @escaping @MainActor @Sendable (VoiceEngine.Heard) -> Void) async throws {
    guard await AVAudioApplication.requestRecordPermission() else { throw MicrophoneOff() }

    try await engine.start { update in Task { @MainActor in hear(update) } }
  }

  /// Waits for the owner's turn to end, or nil when it's cancelled first.
  func turn(_ turn: VoiceTurn) async -> Ending? {
    let started = Date()

    while !Task.isCancelled {
      try? await Task.sleep(for: turn.check)

      guard !Task.isCancelled else { break }

      if let failure = engine.failure { return .failed(failure.localizedDescription) }

      switch turn.outcome(
        heard: engine.heard, sinceWords: engine.sinceWords, listening: Date().timeIntervalSince(started))
      {
      case .waiting: continue
      case .said: return .said(engine.take())
      case .quiet: return .quiet
      }
    }

    return nil
  }

  /// Whether the owner can talk over Visor's voice, which the mic otherwise hears too.
  var cancelsEcho: Bool { engine.cancelsEcho }

  /// What the owner has said so far, which starts the next turn afresh.
  func take() -> String { engine.take() }

  func ask(_ text: String, client: VisorClient) async throws -> String {
    nonisolated struct Answer: Decodable { let speech: String }

    let answer: Answer = try await client.post("/api/voice/ask", ["text": text])

    return answer.speech
  }

  /// Says `text` in Visor's own voice, which the server reads with Piper, handing the clip's bars to
  /// `show` as they move. The answer matters more than the voice, so the phone's own says it when
  /// the clip can't be had or played, and nothing does once the owner has cut in.
  func speak(_ text: String, client: VisorClient, every: Duration, show: @escaping @MainActor ([Float]) -> Void) async {
    let clip: VoiceClip
    let audio: Data

    do {
      clip = try await client.post("/api/speech/speak", ["text": text])
      audio = try await client.download("/api/speech/clips/\(VisorClient.escape(clip.id))/audio")
    } catch {
      guard !Task.isCancelled else { return }

      return await engine.say(text)
    }

    let bars = clip.bars(VoiceLevels.count).map(Float.init)
    let pulse = Task { @MainActor in
      let started = Date()

      while !Task.isCancelled {
        show(VoiceLevels.pulse(bars, at: Date().timeIntervalSince(started)))
        try? await Task.sleep(for: every)
      }
    }

    defer { pulse.cancel() }

    do {
      try await engine.play(audio)
    } catch {
      await engine.say(text)
    }
  }

  /// Stops Visor's voice at once, as when the owner talks over it.
  func hush() { engine.hush() }

  func stop() { engine.stop() }
}
