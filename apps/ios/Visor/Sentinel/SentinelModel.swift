import AVFAudio
import Foundation
import Observation
import Speech
import VisorKit

/// Sentinel's loop, as the frame runs it: listen, ask the day's voice chat, speak the answer, and
/// listen again when the answer asks something.
@Observable
final class SentinelModel {
  enum Phase: Equatable {
    case listening, thinking, speaking
    case failed(String)
  }

  private(set) var phase: Phase = .listening
  private(set) var heard = ""
  private(set) var reply = ""
  /// The bars under the mark, from the mic while listening and the clip while speaking.
  private(set) var levels: [Float] = Array(repeating: 0.1, count: 13)

  @ObservationIgnored private var listener: Listener?
  @ObservationIgnored private var player: AVAudioPlayer?
  @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
  @ObservationIgnored private var loop: Task<Void, Never>?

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
    listener?.stop()
    player?.stop()
    synthesizer.stopSpeaking(at: .immediate)
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  /// "Done talking": sends what was heard now.
  func doneTalking() { listener?.stop() }

  private func run(_ app: AppModel) async {
    guard await AVAudioApplication.requestRecordPermission() else {
      phase = .failed("Visor needs the microphone. Turn it on in Settings, Visor.")

      return
    }

    while !Task.isCancelled {
      phase = .listening
      heard = ""
      reply = ""

      let listener = Listener()

      self.listener = listener

      let text: String

      do {
        text = try await listener.listen { [weak self] update in
          Task { @MainActor in
            self?.heard = update.text

            if update.level > 0 { self?.push(update.level) }
          }
        }
      } catch {
        phase = .failed("Listening stopped: \(error.localizedDescription)")

        return
      }

      guard !Task.isCancelled else { return }

      guard !text.isEmpty else {
        phase = .failed("I didn't catch that.")

        return
      }

      heard = text
      phase = .thinking
      levels = Array(repeating: 0.05, count: levels.count)

      guard let client = app.client else { return }

      do {
        let answer: Answer = try await client.post("/api/voice/ask", ["text": text])

        guard !Task.isCancelled else { return }

        reply = answer.speech
        phase = .speaking
        await speak(answer.speech, client: client)

        if !answer.listen { return }
      } catch {
        phase = .failed(error.localizedDescription)

        return
      }
    }
  }

  // Visor's own voice, through Piper on the server; the phone's when the server can't speak.
  private func speak(_ text: String, client: VisorClient) async {
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)

    if let clip: Clip = try? await client.post("/api/speech/speak", ["text": text]),
      let audio = try? await client.download("/api/speech/clips/\(clip.id)/audio"),
      let player = try? AVAudioPlayer(data: audio)
    {
      self.player = player
      player.play()

      let bars = Self.bars(clip.waveform, count: levels.count)
      let started = Date()

      while player.isPlaying, !Task.isCancelled {
        let at = Date().timeIntervalSince(started) / max(clip.seconds, 0.1)

        levels = bars.enumerated().map { index, bar in bar * Float(0.6 + 0.4 * abs(sin(at * 9 + Double(index)))) }
        try? await Task.sleep(for: .milliseconds(80))
      }

      return
    }

    let utterance = AVSpeechUtterance(string: text)

    synthesizer.speak(utterance)

    while synthesizer.isSpeaking, !Task.isCancelled {
      levels = levels.indices.map { _ in Float.random(in: 0.2...0.9) }
      try? await Task.sleep(for: .milliseconds(120))
    }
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
