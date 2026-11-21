import AVFAudio
import Foundation
import Observation
import Speech
import VisorKit

/// Sentinel's conversation, hands free: the owner talks, a pause ends their turn, Visor answers out
/// loud, and it listens again on its own. Talking over Visor while it thinks or speaks cuts it off,
/// and a while of quiet puts it to rest until the owner taps to talk.
@Observable
final class SentinelModel {
  enum Phase: Equatable {
    case listening, thinking, speaking
    /// Quiet for a while, so the mic is off until a tap.
    case resting
    case failed(String)
  }

  private(set) var phase: Phase = .listening
  private(set) var heard = ""
  private(set) var reply = ""
  /// The bars under the mark, from the mic while listening and the clip while speaking.
  private(set) var levels: [Float] = Array(repeating: 0.1, count: 13)

  @ObservationIgnored private var engine: VoiceEngine?
  @ObservationIgnored private var loop: Task<Void, Never>?
  @ObservationIgnored private var answering: Task<Void, Never>?
  @ObservationIgnored private var listeningSince = Date()

  /// How long a pause after words ends the owner's turn.
  static let pause: TimeInterval = 1.3
  /// How long the mic stays open with nothing said before Sentinel rests.
  static let rest: TimeInterval = 10

  nonisolated struct Answer: Decodable {
    let speech: String
    let listen: Bool
  }

  nonisolated struct Clip: Decodable {
    let id: String
    let seconds: Double
    let waveform: String
  }

  func start(_ app: AppModel) {
    loop?.cancel()
    loop = Task { await run(app) }
  }

  func stop() {
    loop?.cancel()
    answering?.cancel()
    engine?.stop()
    engine = nil
  }

  private func run(_ app: AppModel) async {
    guard await AVAudioApplication.requestRecordPermission() else {
      phase = .failed("Visor needs the microphone. Turn it on in Settings, Visor.")

      return
    }

    let engine = VoiceEngine()

    self.engine = engine

    do {
      try await engine.start { [weak self] update in
        Task { @MainActor in self?.hear(update) }
      }
    } catch {
      phase = .failed("Listening stopped: \(error.localizedDescription)")

      return
    }

    listen()

    // A turn ends at a pause once something was said; nothing said for a while puts Sentinel to rest.
    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(150))

      guard phase == .listening else { continue }

      if !engine.heard.isEmpty, engine.sinceWords > Self.pause {
        let said = engine.take()

        answering = Task { await answer(said, app: app, engine: engine) }
      } else if engine.heard.isEmpty, Date().timeIntervalSince(listeningSince) > Self.rest {
        phase = .resting
        engine.stop()
        self.engine = nil

        return
      }
    }
  }

  private func listen() {
    phase = .listening
    heard = ""
    listeningSince = Date()
  }

  // What the mic hears; words over Visor's thinking or voice cut it off, unless they're its own echo.
  private func hear(_ update: VoiceEngine.Heard) {
    if update.level > 0 { push(update.level) }

    guard !update.text.isEmpty else { return }

    switch phase {
    case .listening:
      heard = update.text
    case .thinking, .speaking:
      let words = update.text.split(separator: " ")

      guard words.count >= 2, !reply.lowercased().contains(update.text.lowercased()) else { return }

      answering?.cancel()
      engine?.hush()
      listen()
      heard = update.text
    default:
      break
    }
  }

  private func answer(_ text: String, app: AppModel, engine: VoiceEngine) async {
    heard = text
    reply = ""
    phase = .thinking
    levels = Array(repeating: 0.05, count: levels.count)

    guard let client = app.client else { return listen() }

    do {
      let answer: Answer = try await client.post("/api/voice/ask", ["text": text])

      guard !Task.isCancelled else { return }

      reply = answer.speech
      phase = .speaking
      _ = engine.take()
      await speak(answer.speech, client: client, engine: engine)

      guard !Task.isCancelled else { return }

      listen()
    } catch {
      if !Task.isCancelled { phase = .failed(error.localizedDescription) }
    }
  }

  // Visor's own voice, through Piper on the server; the phone's when the server can't speak.
  private func speak(_ text: String, client: VisorClient, engine: VoiceEngine) async {
    if let clip: Clip = try? await client.post("/api/speech/speak", ["text": text]),
      let audio = try? await client.download("/api/speech/clips/\(clip.id)/audio")
    {
      let bars = Self.bars(clip.waveform, count: levels.count)
      let pulse = Task { @MainActor [weak self] in
        let started = Date()

        while !Task.isCancelled {
          let at = Date().timeIntervalSince(started)

          self?.levels = bars.enumerated().map { index, bar in bar * Float(0.6 + 0.4 * abs(sin(at * 9 + Double(index))))
          }
          try? await Task.sleep(for: .milliseconds(80))
        }
      }

      await engine.play(audio)
      pulse.cancel()

      return
    }

    await engine.say(text)
  }

  private func push(_ level: Float) {
    levels.removeFirst()
    levels.append(max(0.08, level))
  }

  private static func bars(_ waveform: String, count: Int) -> [Float] {
    guard let data = Data(base64Encoded: waveform), !data.isEmpty else { return Array(repeating: 0.5, count: count) }

    return (0..<count).map { index in
      let at = data.index(data.startIndex, offsetBy: min(data.count - 1, index * data.count / count))

      return max(0.15, Float(data[at]) / 255)
    }
  }
}
