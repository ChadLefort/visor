import AVFAudio
import Foundation
import VisorKit

@MainActor
extension VoiceEngine {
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
    var errorDescription: String? {
      #if canImport(UIKit)
        "Visor needs the microphone. Turn it on in Settings, Visor."
      #else
        "Visor needs the microphone. Turn it on in System Settings, Privacy & Security, Microphone."
      #endif
    }
  }

  func begin(
    withPlayback: Bool, cancellingEcho: Bool, appleSpeech: Bool,
    hear: @escaping @MainActor @Sendable (VoiceEngine.Heard) -> Void
  ) async throws {
    guard await AVAudioApplication.requestRecordPermission() else { throw MicrophoneOff() }

    try await start(withPlayback: withPlayback, cancellingEcho: cancellingEcho, appleSpeech: appleSpeech) { update in
      Task { @MainActor in hear(update) }
    }
  }

  func turn(_ turn: VoiceTurn) async -> Ending? {
    let started = Date()

    while !Task.isCancelled {
      try? await Task.sleep(for: turn.check)

      guard !Task.isCancelled else { break }

      if let failure { return .failed(failure.localizedDescription) }

      switch turn.outcome(
        heard: heard, sinceWords: sinceWords, listening: Date().timeIntervalSince(started))
      {
      case .waiting: continue
      case .said: return .said(take())
      case .quiet: return .quiet
      }
    }

    return nil
  }

  func captureUntilPause(_ turn: VoiceTurn) async -> CaptureEnding? {
    var activity = SpeechActivity(pause: turn.pause, patience: turn.patience)
    var locked = false
    let started = Date()

    beginCapture(preRollSeconds: 0.35)

    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(50))

      guard !Task.isCancelled else { return nil }

      let outcome = activity.feed(level: takePeakLevel(), at: Date().timeIntervalSince(started))

      if !locked, activity.spoke {
        lockCapture()
        locked = true
      }

      switch outcome {
      case .waiting, .speaking: continue
      case .ended: return .samples(takeSamples())
      case .quiet:
        _ = takeSamples()

        return .quiet
      }
    }

    return nil
  }

  @discardableResult
  func speak(
    _ text: String, client: VisorClient, every: Duration, show: @escaping @MainActor ([Float]) -> Void
  ) async -> Bool {
    guard VoiceSettings.speaksReplies else { return false }

    let clip: VoiceClip
    let audio: Data

    do {
      clip = try await client.speak(text)
      audio = try await client.voiceClipAudio(clip.id)
    } catch {
      guard !Task.isCancelled else { return true }

      return (try? await say(text)) != nil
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
      try await play(audio)
    } catch {
      return (try? await say(text)) != nil
    }

    return true
  }
}
