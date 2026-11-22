import Foundation
import Observation
import VisorKit

/// Sentinel's conversation. Held, the owner talks while holding the button and letting go sends it.
/// Hands free, a pause ends their turn, Visor answers out loud, and it listens again on its own.
/// Talking over Visor, or holding the button, while it thinks or speaks cuts it off, and a while of
/// quiet puts it to rest until the owner taps to talk.
@Observable
final class SentinelModel {
  enum Phase: Equatable {
    /// Held: the mic is on, waiting for the button.
    case ready
    case listening, thinking, speaking
    /// Quiet for a while, so the mic is off until a tap.
    case resting
    /// The owner hasn't let Visor use the microphone.
    case microphoneOff
    case failed(String)
  }

  private(set) var phase: Phase = .listening
  private(set) var heard = ""
  private(set) var reply = ""
  /// A reply Speak replies left unsaid, which stays up until the owner talks again.
  private(set) var unsaid: String?
  /// The bars under the mark, from the mic while listening and the clip while speaking.
  private(set) var levels = VoiceLevels.resting
  /// A turn the Action button started, which a pause ends rather than the button.
  private(set) var pauseEnds = false

  @ObservationIgnored private var talking: Task<Void, Never>?
  @ObservationIgnored private var answering: Task<Void, Never>?
  @ObservationIgnored private var session: VoiceSession?
  @ObservationIgnored private var app: AppModel?
  @ObservationIgnored private var handsFree = false
  /// What the owner last said and when, since its final words can land again a moment later.
  @ObservationIgnored private var lastSaid = ""
  @ObservationIgnored private var saidAt = Date.distantPast
  @ObservationIgnored private var opening = Opening.waiting
  @ObservationIgnored private var pauseWatch: Task<Void, Never>?
  @ObservationIgnored private var resting: Task<Void, Never>?

  /// How long the held mic stays on with the button untouched. Hands-free rests on
  /// `VoiceTurn.conversation`'s patience instead.
  private static let heldRest: Duration = .seconds(60)

  /// How a held talk begins once the mic is on.
  enum Opening {
    /// Waiting for the button.
    case waiting
    /// Listening until a pause, as the Action button opens Sentinel ready to talk.
    case untilPause
    /// Listening until `release()`, as holding Sentinel's button beside the tabs does.
    case whileHeld
  }

  func start(_ app: AppModel, handsFree: Bool, opening: Opening = .waiting) {
    self.app = app
    self.handsFree = handsFree
    self.opening = opening
    stop()
    talking = Task { await talk(app) }
  }

  /// The Action button again: held, it starts a turn that a pause ends, or sends the one under way.
  func summoned() {
    guard !handsFree else { return }

    if phase == .listening, pauseEnds {
      release()
    } else {
      listenUntilPause()
    }
  }

  // The Action button can't say when it's let go, so a turn it starts ends at a pause instead.
  private func listenUntilPause() {
    press()

    guard let session, let app, phase == .listening else { return }

    pauseEnds = true
    pauseWatch = Task {
      let ending = await session.turn(.question)

      guard !Task.isCancelled else { return }

      pauseEnds = false

      if case .said(let text) = ending {
        await endTurn(text, app: app, session: session)
      } else {
        await endTurn("", app: app, session: session)
      }
    }
  }

  /// Listens, cutting Visor off when it's answering.
  func press() {
    guard let session, phase != .resting, !isFailed else { return }

    endPauseWatch()
    resting?.cancel()
    answering?.cancel()
    unsaid = nil
    session.hush()
    _ = session.take()
    listen()
  }

  /// Sends what was said to Visor.
  func release() {
    // Let go before the mic was on, so there's nothing to send and nothing to start.
    if opening == .whileHeld {
      opening = .waiting
      return
    }

    guard let session, let app, phase == .listening, !handsFree else { return }

    endPauseWatch()
    answering = Task {
      // The transcriber's last words land a moment after the button comes up. SpeechAnalyzer's
      // finalize says when they're published, but not when the results loop has read them.
      try? await Task.sleep(for: .milliseconds(500))

      guard !Task.isCancelled else { return }

      await endTurn(session.take(), app: app, session: session)
    }
  }

  // A held turn's end: Visor answers what was said, then the button waits again, unless the owner
  // cut in or it failed.
  private func endTurn(_ said: String, app: AppModel, session: VoiceSession) async {
    if !said.isEmpty {
      await answer(said, app: app, session: session)

      guard !Task.isCancelled, phase == .thinking || phase == .speaking else { return }
    }

    ready()
  }

  private func endPauseWatch() {
    pauseWatch?.cancel()
    pauseWatch = nil
    pauseEnds = false
  }

  // Held, the mic stays on while the button waits, and goes off once it's been left a while.
  private func ready() {
    phase = .ready
    resting?.cancel()
    resting = Task {
      try? await Task.sleep(for: Self.heldRest)

      guard !Task.isCancelled, phase == .ready else { return }

      phase = .resting
      session?.stop()
    }
  }

  private var isFailed: Bool {
    switch phase {
    case .failed, .microphoneOff: true
    default: false
    }
  }

  func stop() {
    talking?.cancel()
    answering?.cancel()
    endPauseWatch()
    resting?.cancel()
    session?.stop()
  }

  // The mic stays on for the whole talk, so the owner can cut in. Hands-free it goes off however the
  // talk ends, and held when Sentinel rests or stops.
  private func talk(_ app: AppModel) async {
    let session = VoiceSession()

    self.session = session

    do {
      try await session.start { [weak self] in self?.hear($0) }
    } catch is VoiceSession.MicrophoneOff {
      session.stop()
      phase = .microphoneOff

      return
    } catch {
      session.stop()
      phase = .failed("Listening stopped: \(error.localizedDescription)")

      return
    }

    guard !Task.isCancelled else { return session.stop() }
    guard handsFree else { return hold() }

    defer { session.stop() }

    listen()

    while let ending = await session.turn(.conversation) {
      switch ending {
      case .said(let text) where VoiceTurn.isEcho(text, of: reply) || repeats(text):
        _ = session.take()
        listen()

        continue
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

      // Unless the owner cut in, what the mic heard meanwhile was Visor itself, which the echo
      // canceller doesn't always take out.
      if !Task.isCancelled, phase != .listening {
        _ = session.take()
        listen()
      }
    }
  }

  private func hold() {
    ready()

    let opening = opening

    self.opening = .waiting

    switch opening {
    case .waiting: break
    case .untilPause: listenUntilPause()
    case .whileHeld: press()
    }
  }

  private func repeats(_ text: String) -> Bool {
    Date().timeIntervalSince(saidAt) < 8 && VoiceTurn.isEcho(text, of: lastSaid)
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
      guard handsFree else { return }

      let words = update.text.split(separator: " ")

      // Without the echo canceller, what the mic hears while Visor speaks is mostly Visor.
      guard phase == .thinking || session?.cancelsEcho == true else { return }
      guard words.count >= 2, !VoiceTurn.isEcho(update.text, of: reply), !repeats(update.text) else { return }

      answering?.cancel()
      session?.hush()
      listen()
      heard = update.text
    default:
      break
    }
  }

  private func answer(_ text: String, app: AppModel, session: VoiceSession) async {
    lastSaid = text
    saidAt = Date()
    heard = text
    reply = ""
    unsaid = nil
    phase = .thinking
    levels = VoiceLevels.thinking

    guard let client = app.voiceClient else {
      phase = .failed(NotSignedIn().localizedDescription)

      return
    }

    do {
      let speech = try await client.askVoice(text)

      guard !Task.isCancelled else { return }

      reply = speech
      phase = .speaking
      _ = session.take()
      let spoke = await session.speak(speech, client: client, every: .milliseconds(80)) { [weak self] in
        self?.levels = $0
      }

      if !spoke { unsaid = speech }
    } catch {
      if !Task.isCancelled { phase = .failed(error.localizedDescription) }
    }
  }
}
