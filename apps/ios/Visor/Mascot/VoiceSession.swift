import AVFAudio
import Foundation
import UIKit
import VisorKit

/// One go at talking: the mic and Visor's voice for as long as it runs, when the owner's turn ends,
/// asking Visor and saying its answer. The mascot's screen, Ask Visor and dictation each run one, and
/// stop it when they're done, however they finish.
final class VoiceSession {
  enum Ending: Equatable {
    case said(String)
    case quiet
    case failed(String)
  }

  enum CaptureEnding {
    case samples([Float])
    case quiet
  }

  struct MicrophoneOff: LocalizedError {
    var errorDescription: String? { "Visor needs the microphone. Turn it on in Settings, Visor." }

    static var settings: URL? { URL(string: UIApplication.openSettingsURLString) }
  }

  private let engine = VoiceEngine()

  func start(
    withPlayback: Bool, cancellingEcho: Bool, appleSpeech: Bool,
    hear: @escaping @MainActor @Sendable (VoiceEngine.Heard) -> Void
  ) async throws {
    guard await AVAudioApplication.requestRecordPermission() else { throw MicrophoneOff() }

    try await engine.start(withPlayback: withPlayback, cancellingEcho: cancellingEcho, appleSpeech: appleSpeech) {
      update in
      Task { @MainActor in hear(update) }
    }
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

  var cancelsEcho: Bool { engine.cancelsEcho }

  var failure: Error? { engine.failure }

  func beginCapture() { engine.beginCapture() }

  func takeSamples() -> [Float] { engine.takeSamples() }

  /// Captures 16 kHz PCM with a short pre-roll until adaptive voice activity detects a pause after
  /// speech, or until patience runs out with no speech. Returns nil when cancelled first.
  func captureUntilPause(_ turn: VoiceTurn) async -> CaptureEnding? {
    var activity = SpeechActivity(pause: turn.pause, patience: turn.patience)
    var locked = false
    let started = Date()

    engine.beginCapture(preRollSeconds: 0.35)

    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(50))

      guard !Task.isCancelled else { return nil }

      let outcome = activity.feed(level: engine.takePeakLevel(), at: Date().timeIntervalSince(started))

      if !locked, activity.spoke {
        engine.lockCapture()
        locked = true
      }

      switch outcome {
      case .waiting, .speaking: continue
      case .ended: return .samples(engine.takeSamples())
      case .quiet:
        _ = engine.takeSamples()

        return .quiet
      }
    }

    return nil
  }

  func finishSpeech() async -> String { await engine.finishSpeech() }

  func finishTurn() async -> String { await engine.finishTurn() }

  func finishCapture() async -> [Float] { await engine.finishCapture() }

  func take(skippingEcho: Bool = false) -> String { engine.take(skippingEcho: skippingEcho) }

  /// Says `text` in Visor's own voice, which the server reads with Piper, handing the clip's bars to
  /// `show` as they move. The answer matters more than the voice, so the phone's own says it when
  /// the clip can't be had or played, and nothing does once the owner has cut in. Returns false when
  /// it said nothing: with Speak replies off, or when the phone's own voice couldn't play either.
  @discardableResult
  func speak(
    _ text: String, client: VisorClient, every: Duration, show: @escaping @MainActor ([Float]) -> Void
  ) async -> Bool {
    guard AppPreferences.speaksReplies else { return false }

    let clip: VoiceClip
    let audio: Data

    do {
      clip = try await client.speak(text)
      audio = try await client.voiceClipAudio(clip.id)
    } catch {
      guard !Task.isCancelled else { return true }

      return (try? await engine.say(text)) != nil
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
      return (try? await engine.say(text)) != nil
    }

    return true
  }

  func hush() { engine.hush() }

  func stop() { engine.stop() }
}
