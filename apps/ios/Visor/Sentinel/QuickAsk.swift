import ActivityKit
import Foundation
import UIKit
import VisorKit

/// One question to Visor from the Action button, without opening the app. It listens until the owner
/// pauses, asks, and says the answer, with Sentinel's bars moving in the Dynamic Island the whole way.
/// A tap on the island opens Sentinel in the app for a longer talk.
@MainActor
final class QuickAsk {
  static let shared = QuickAsk()

  private typealias State = VoiceActivityAttributes.ContentState
  private typealias Gaze = VoiceActivityAttributes.Gaze

  private var session: VoiceSession?
  private var activity: Activity<VoiceActivityAttributes>?
  private var task: Task<Void, Never>?
  private var scan: Task<Void, Never>?
  private var state = State.start
  private var pushed = Date.distantPast

  var running: Bool { activity != nil }

  /// Starts listening, or stops when it already is.
  func toggle() async throws {
    if running { return stop() }

    state = .start
    activity = try Activity.request(
      attributes: VoiceActivityAttributes(), content: .init(state: state, staleDate: nil), pushType: nil)

    let session = VoiceSession()

    self.session = session

    do {
      try await session.start { [weak self] in self?.hear($0) }
    } catch {
      return finish("Visor couldn't listen: \(error.localizedDescription)")
    }

    // Stopped again while the mic was starting.
    guard self.session === session else { return session.stop() }

    task = Task { await ask(session) }
  }

  func stop() {
    guard running else { return }

    task?.cancel()
    finish(nil)
  }

  private func hear(_ heard: VoiceEngine.Heard) {
    guard state.phase == .listening else { return }

    if heard.level > 0 { state.levels = VoiceLevels.pushing(heard.level, onto: state.levels) }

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

  private func ask(_ session: VoiceSession) async {
    let said: String

    switch await session.turn(.question) {
    case nil: return
    case .quiet: return finish("Didn't hear anything.")
    case .failed(let problem): return finish(problem)
    case .said(let text): said = text
    }

    state.phase = .thinking
    state.heard = said
    state.levels = VoiceLevels.thinking
    think()

    guard let client = AppModel.shared.client else { return finish("Open Visor to sign in.") }

    do {
      let speech = try await session.ask(said, client: client)

      guard !Task.isCancelled else { return }

      speak(speech)
      await session.speak(speech, client: client, every: .milliseconds(220)) { [weak self] levels in
        self?.state.levels = levels
        self?.push()
      }

      if !Task.isCancelled { finish(nil) }
    } catch {
      if !Task.isCancelled { finish(error.localizedDescription) }
    }
  }

  // Sentinel scans side to side while Visor thinks, a push each way, as the app's eye does; with
  // Reduce Motion it looks ahead instead.
  private func think() {
    let still = UIAccessibility.isReduceMotionEnabled

    state.look = still ? .ahead : Gaze(x: -3, y: 0)
    push(now: true)
    scan?.cancel()
    scan =
      still
      ? nil
      : Task { [weak self] in
        while !Task.isCancelled {
          try? await Task.sleep(for: .milliseconds(700))

          guard let self, !Task.isCancelled, state.phase == .thinking else { return }

          state.look = Gaze(x: -state.look.x, y: 0)
          push(now: true)
        }
      }
  }

  private func speak(_ reply: String) {
    scan?.cancel()
    state.phase = .speaking
    state.reply = reply
    state.look = .ahead
    push(now: true)
  }

  private func finish(_ problem: String?) {
    scan?.cancel()
    session?.stop()
    session = nil
    task = nil
    state.phase = .done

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
            state.phase = .thinking
            state.levels = VoiceLevels.thinking
            think()
          } else if step == 52 {
            speak("Two things need you: TEST-428 waits on approval, and the dependency review starts at nine.")
          }

          if state.phase == .listening {
            state.heard = String("What needs me this morning?".prefix(step))
            state.levels = Array(state.levels.dropFirst()) + [Float(0.2 + 0.7 * abs(sin(at * 3)))]
          } else if state.phase == .speaking {
            state.levels = (0..<VoiceLevels.count).map { Float(0.25 + 0.6 * abs(sin(at * 7 + Double($0)))) }
          }

          push(now: true)
          try? await Task.sleep(for: .milliseconds(250))
        }

        finish(nil)
      }
    }
  #endif
}
