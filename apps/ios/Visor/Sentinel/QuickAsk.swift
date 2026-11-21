import ActivityKit
import Foundation
import VisorKit

/// One question to Visor from the Action button, without opening the app. It listens until the owner
/// pauses, asks, and says the answer, with Sentinel's bars moving in the Dynamic Island the whole way.
/// A tap on the island opens Sentinel in the app for a longer talk.
@MainActor
final class QuickAsk {
  static let shared = QuickAsk()

  private typealias State = VoiceActivityAttributes.ContentState

  private var engine: VoiceEngine?
  private var activity: Activity<VoiceActivityAttributes>?
  private var task: Task<Void, Never>?
  private var state = State.start
  private var pushed = Date.distantPast

  /// How long it waits for the owner to start talking.
  static let patience: TimeInterval = 8

  var running: Bool { activity != nil }

  /// Starts listening, or stops when it already is.
  func toggle() async throws {
    if running { return stop() }

    state = .start
    activity = try Activity.request(
      attributes: VoiceActivityAttributes(), content: .init(state: state, staleDate: nil), pushType: nil)

    let engine = VoiceEngine()

    self.engine = engine

    do {
      try await engine.start { [weak self] heard in
        Task { @MainActor in self?.hear(heard) }
      }
    } catch {
      return finish("Visor couldn't listen: \(error.localizedDescription)")
    }

    task = Task { await run(engine) }
  }

  func stop() {
    guard running else { return }

    task?.cancel()
    finish(nil)
  }

  private func hear(_ heard: VoiceEngine.Heard) {
    guard state.phase == "listening" else { return }

    if heard.level > 0 { state.levels = Array(state.levels.dropFirst()) + [max(0.08, heard.level)] }

    if !heard.text.isEmpty { state.heard = heard.text }

    push()
  }

  // The system draws a Live Activity's updates a few times a second at most.
  private func push(now: Bool = false) {
    guard now || Date().timeIntervalSince(pushed) > 0.2, let activity else { return }

    pushed = .now

    let content = ActivityContent(state: state, staleDate: nil)
    let id = activity.id

    Task.detached { await Self.activity(id)?.update(content) }
  }

  private func run(_ engine: VoiceEngine) async {
    let started = Date()

    while !Task.isCancelled {
      try? await Task.sleep(for: .milliseconds(150))

      if !engine.heard.isEmpty, engine.sinceWords > SentinelModel.pause { break }

      if engine.heard.isEmpty, Date().timeIntervalSince(started) > Self.patience {
        return finish("Didn't hear anything.")
      }
    }

    guard !Task.isCancelled else { return }

    let said = engine.take()

    state.phase = "thinking"
    state.heard = said
    state.levels = Array(repeating: 0.05, count: State.bars)
    push(now: true)

    guard let client = AppModel.shared.client else { return finish("Open Visor to sign in.") }

    do {
      let answer: SentinelModel.Answer = try await client.post("/api/voice/ask", ["text": said])

      guard !Task.isCancelled else { return }

      state.phase = "speaking"
      state.reply = answer.speech
      push(now: true)
      await speak(answer.speech, client: client, engine: engine)
      finish(nil)
    } catch {
      if !Task.isCancelled { finish(error.localizedDescription) }
    }
  }

  // Visor's own voice with the clip's waveform pulsing in the island; the phone's when the server can't.
  private func speak(_ text: String, client: VisorClient, engine: VoiceEngine) async {
    guard let clip: SentinelModel.Clip = try? await client.post("/api/speech/speak", ["text": text]),
      let audio = try? await client.download("/api/speech/clips/\(clip.id)/audio")
    else { return await engine.say(text) }

    let bars = SentinelModel.bars(clip.waveform, count: State.bars)
    let pulse = Task { @MainActor [weak self] in
      let started = Date()

      while !Task.isCancelled {
        let at = Date().timeIntervalSince(started)

        self?.state.levels = bars.enumerated().map { index, bar in
          bar * Float(0.6 + 0.4 * abs(sin(at * 9 + Double(index))))
        }
        self?.push()
        try? await Task.sleep(for: .milliseconds(220))
      }
    }

    await engine.play(audio)
    pulse.cancel()
  }

  private func finish(_ problem: String?) {
    engine?.stop()
    engine = nil
    task = nil
    state.phase = "done"

    if let problem { state.reply = problem }

    let content = ActivityContent(state: state, staleDate: nil)
    let id = activity?.id

    activity = nil
    Task.detached { await id.flatMap(Self.activity)?.end(content, dismissalPolicy: .after(.now.addingTimeInterval(8))) }
  }

  // Found by its id where it's used, since an activity can't be sent between threads.
  private nonisolated static func activity(_ id: String) -> Activity<VoiceActivityAttributes>? {
    Activity<VoiceActivityAttributes>.activities.first { $0.id == id }
  }

  #if DEBUG
    /// Walks the island through a question without the mic or a server, for screenshots:
    /// `-VisorQuickAskDemo YES`.
    func demo() {
      state = .start
      activity = try? Activity.request(
        attributes: VoiceActivityAttributes(), content: .init(state: state, staleDate: nil), pushType: nil)
      task = Task {
        for step in 0..<200 {
          let at = Double(step) * 0.25

          if step == 40 {
            state.phase = "thinking"
            state.levels = Array(repeating: 0.05, count: State.bars)
          } else if step == 52 {
            state.phase = "speaking"
            state.reply = "Two things need you: TEST-428 waits on approval, and the dependency review starts at nine."
          }

          if state.phase == "listening" {
            state.heard = String("What needs me this morning?".prefix(step))
            state.levels = Array(state.levels.dropFirst()) + [Float(0.2 + 0.7 * abs(sin(at * 3)))]
          } else if state.phase == "speaking" {
            state.levels = (0..<State.bars).map { Float(0.25 + 0.6 * abs(sin(at * 7 + Double($0)))) }
          }

          push(now: true)
          try? await Task.sleep(for: .milliseconds(250))
        }

        finish(nil)
      }
    }
  #endif
}
