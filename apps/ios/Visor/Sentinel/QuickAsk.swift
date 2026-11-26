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

  func toggle() async throws {
    if running { return stop() }

    state = .start
    activity = try Activity.request(
      attributes: VoiceActivityAttributes(), content: .init(state: state, staleDate: nil), pushType: nil)

    let session = VoiceSession()
    let useWhisper = WhisperStore.shared.engine == .whisper && WhisperStore.shared.activeModel != nil

    self.session = session

    do {
      try await session.start(withPlayback: true, appleSpeech: !useWhisper) { [weak self] in self?.hear($0) }
    } catch {
      return finish("Visor couldn't listen: \(error.localizedDescription)")
    }

    guard self.session === session else { return session.stop() }

    task = Task { await ask(session, useWhisper: useWhisper) }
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

  private func ask(_ session: VoiceSession, useWhisper: Bool) async {
    let said: String

    if useWhisper {
      switch await session.captureUntilPause(.question) {
      case nil: return
      case .quiet: return finish("Didn't hear anything.")
      case .samples(let samples):
        state.phase = .thinking
        state.levels = VoiceLevels.thinking
        think()

        do {
          said = try await WhisperStore.shared.transcribe(samples: samples)
        } catch {
          return finish(error.localizedDescription)
        }

        guard !Task.isCancelled else { return }

        if said.isEmpty { return finish("Didn't hear anything.") }
      }
    } else {
      switch await session.turn(.question) {
      case nil: return
      case .quiet: return finish("Didn't hear anything.")
      case .failed(let problem): return finish(problem)
      case .said(let text): said = text
      }

      state.phase = .thinking
      state.levels = VoiceLevels.thinking
      think()
    }

    state.heard = said

    guard let client = AppModel.shared.voiceClient else { return finish("Open Visor to sign in.") }

    do {
      let speech = try await client.askVoice(said)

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

  private func think() {
    scan?.cancel()
    scan = nil

    guard !UIAccessibility.isReduceMotionEnabled else {
      state.look = .ahead

      return push(now: true)
    }

    scan = Task { [weak self] in
      await SentinelEye.scan { x in
        self?.state.look = Gaze(x: Int(x), y: 0)
        self?.push(now: true)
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
}
