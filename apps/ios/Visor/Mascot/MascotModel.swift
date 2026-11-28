import Foundation
import Observation
import VisorKit

/// The mascot's conversation. Held, the owner talks while holding the button and letting go sends it.
/// Hands free, a pause ends their turn, Visor answers out loud, and it listens again on its own.
/// Talking over Visor, or holding the button, while it thinks or speaks cuts it off, and a while of
/// quiet puts it to rest until the owner taps to talk.
@Observable
final class MascotModel {
  enum Phase: Equatable {
    /// The mic and the transcriber getting ready, before anything said can be heard.
    case starting
    case ready
    case listening, thinking, speaking
    case resting
    case microphoneOff
    case failed(String)
  }

  private(set) var phase: Phase = .starting
  private(set) var heard = ""
  private(set) var reply = ""
  private(set) var unsaid: String?
  private(set) var levels = VoiceLevels.resting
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
  @ObservationIgnored private var whisperActive = false
  @ObservationIgnored private var pauseWatch: Task<Void, Never>?
  @ObservationIgnored private var resting: Task<Void, Never>?

  private static let heldRest: Duration = .seconds(60)

  enum Opening {
    case waiting
    case untilPause
    case whileHeld
  }

  func start(_ app: AppModel, handsFree: Bool, opening: Opening = .waiting) {
    #if DEBUG
      if let demo = DemoMode.mascot {
        stop()
        heard = "What needs me this morning?"
        reply = "TEST-428 passed review and is ready to publish. PR #124 is approved and ready to merge."
        phase = demo == "listening" ? .listening : demo == "thinking" ? .thinking : .speaking
        levels = demo == "thinking" ? VoiceLevels.thinking : DemoMode.demoVoiceLevels

        return
      }
    #endif

    self.app = app
    self.handsFree = handsFree
    self.opening = opening
    stop()
    phase = .starting
    talking = Task { await talk(app) }
  }

  /// The Action button or VoiceOver's Talk, asking again while the mascot is open.
  func summoned() {
    guard let app else { return }

    switch phase {
    case .starting:
      opening = .untilPause
    case .resting, .failed, .microphoneOff:
      start(app, handsFree: handsFree, opening: .untilPause)
    case .ready, .listening, .thinking, .speaking:
      guard !handsFree else { return }

      if phase == .listening, pauseEnds { release() } else { listenUntilPause() }
    }
  }

  /// Leaving the app takes the mic away, so the mascot rests until it's asked again.
  func rest() {
    guard !isFailed, phase != .resting else { return }

    stop()
    phase = .resting
  }

  // The Action button can't say when it's let go, so a turn it starts ends at a pause instead.
  private func listenUntilPause() {
    press()

    guard let session, let app, phase == .listening else { return }

    pauseEnds = true
    pauseWatch = Task {
      if whisperActive {
        let captured = await session.captureUntilPause(.question)

        guard !Task.isCancelled else { return }

        pauseEnds = false

        if case .samples(let samples) = captured {
          await transcribeAndFinish(samples, app: app, session: session)
        } else {
          await endTurn("", app: app, session: session)
        }

        return
      }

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

  func press() {
    if phase == .starting {
      opening = .whileHeld

      return
    }

    guard let session, phase != .resting, !isFailed else { return }

    // What the mic heard before isn't the owner's turn: Visor's own voice, if it was speaking.
    _ = session.take(skippingEcho: phase == .speaking)
    listenHeld(session)
  }

  /// Nothing's heard before the mic starts, so letting go before then leaves the mascot ready.
  func release() {
    if phase == .starting {
      if opening == .whileHeld { opening = .waiting }

      return
    }

    guard let session, let app, phase == .listening, !handsFree else { return }

    endPauseWatch()
    phase = .thinking
    levels = VoiceLevels.thinking

    answering = Task {
      if whisperActive {
        let samples = await session.finishCapture()

        guard !Task.isCancelled else { return }

        await transcribeAndFinish(samples, app: app, session: session)
      } else {
        let said = await session.finishTurn()

        guard !Task.isCancelled else { return }

        await endTurn(said, app: app, session: session)
      }
    }
  }

  private func listenHeld(_ session: VoiceSession) {
    endPauseWatch()
    resting?.cancel()
    answering?.cancel()
    unsaid = nil
    session.hush()
    if whisperActive { session.beginCapture() }
    listen()
  }

  private func transcribeAndFinish(_ samples: [Float], app: AppModel, session: VoiceSession) async {
    phase = .thinking
    heard = ""
    levels = VoiceLevels.thinking

    do {
      let said = try await WhisperStore.shared.transcribe(samples: samples)

      guard !Task.isCancelled else { return }

      await endTurn(said, app: app, session: session)
    } catch {
      guard !Task.isCancelled else { return }

      phase = .failed(error.localizedDescription)
    }
  }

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
  // talk ends, and held when the mascot rests or stops.
  private func talk(_ app: AppModel) async {
    let session = VoiceSession()
    let useWhisper = !handsFree && WhisperStore.shared.usesWhisper

    self.session = session
    whisperActive = useWhisper

    do {
      try await session.start(withPlayback: true, cancellingEcho: handsFree, appleSpeech: !useWhisper) {
        [weak self] in self?.hear($0)
      }
    } catch is VoiceSession.MicrophoneOff {
      session.stop()
      phase = .microphoneOff

      return
    } catch {
      session.stop()

      // Stopped while starting, by a new start or rest, which say what the mascot shows.
      guard !Task.isCancelled else { return }

      phase = .failed("Listening stopped: \(error.localizedDescription)")

      return
    }

    guard !Task.isCancelled else { return session.stop() }
    guard handsFree else { return hold(session) }

    defer { session.stop() }

    listen()

    while let ending = await session.turn(.conversation) {
      switch ending {
      case .said(let text) where VoiceTurn.isEcho(text, of: reply) || repeats(text):
        _ = session.take(skippingEcho: true)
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
        _ = session.take(skippingEcho: true)
        listen()
      }
    }
  }

  private func hold(_ session: VoiceSession) {
    ready()

    let opening = opening

    self.opening = .waiting

    switch opening {
    case .waiting: break
    case .untilPause: listenUntilPause()
    // Held since before the mic started, so all it has heard since is the owner's.
    case .whileHeld: listenHeld(session)
    }
  }

  private func repeats(_ text: String) -> Bool {
    Date().timeIntervalSince(saidAt) < 8 && VoiceTurn.isEcho(text, of: lastSaid)
  }

  private func listen() {
    phase = .listening
    heard = ""
  }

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
