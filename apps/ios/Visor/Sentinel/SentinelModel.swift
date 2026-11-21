import Foundation
import Observation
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
  private(set) var levels = VoiceLevels.resting

  @ObservationIgnored private var talking: Task<Void, Never>?
  @ObservationIgnored private var answering: Task<Void, Never>?
  @ObservationIgnored private var session: VoiceSession?

  func start(_ app: AppModel) {
    talking?.cancel()
    talking = Task { await talk(app) }
  }

  func stop() {
    talking?.cancel()
    answering?.cancel()
    session?.hush()
  }

  // The mic stays on for the whole talk, so the owner can cut in, and goes off however it ends.
  private func talk(_ app: AppModel) async {
    let session = VoiceSession()

    self.session = session

    defer { session.stop() }

    listen()

    do {
      try await session.start { [weak self] in self?.hear($0) }
    } catch let error as VoiceSession.MicrophoneOff {
      phase = .failed(error.localizedDescription)

      return
    } catch {
      phase = .failed("Listening stopped: \(error.localizedDescription)")

      return
    }

    while let ending = await session.turn(.conversation) {
      switch ending {
      case .said(let text):
        let answer = Task { await answer(text, app: app, session: session) }

        answering = answer
        await answer.value

        if case .failed = phase { return }
      case .quiet:
        phase = .resting

        return
      case .failed(let problem):
        phase = .failed(problem)

        return
      }

      if !Task.isCancelled, phase != .listening { listen() }
    }
  }

  private func listen() {
    phase = .listening
    heard = ""
  }

  // What the mic hears; words over Visor's thinking or voice cut it off, unless they're its own echo.
  private func hear(_ update: VoiceEngine.Heard) {
    if update.level > 0 { levels = VoiceLevels.pushing(update.level, onto: levels) }

    guard !update.text.isEmpty else { return }

    switch phase {
    case .listening:
      heard = update.text
    case .thinking, .speaking:
      let words = update.text.split(separator: " ")

      guard words.count >= 2, !reply.lowercased().contains(update.text.lowercased()) else { return }

      answering?.cancel()
      session?.hush()
      listen()
      heard = update.text
    default:
      break
    }
  }

  private func answer(_ text: String, app: AppModel, session: VoiceSession) async {
    heard = text
    reply = ""
    phase = .thinking
    levels = VoiceLevels.thinking

    guard let client = app.client else { return }

    do {
      let speech = try await session.ask(text, client: client)

      guard !Task.isCancelled else { return }

      reply = speech
      phase = .speaking
      _ = session.take()
      try await session.speak(speech, client: client, every: .milliseconds(80)) { [weak self] in self?.levels = $0 }
    } catch {
      if !Task.isCancelled { phase = .failed(error.localizedDescription) }
    }
  }
}
