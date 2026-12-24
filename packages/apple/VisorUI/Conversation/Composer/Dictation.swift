import Observation
import SwiftUI
import VisorKit

@Observable
final class Dictation {
  struct Heard: Equatable {
    let count: Int
    let before: String
    let text: String
  }

  enum Phase: Equatable {
    case idle
    case recording
    case transcribing(String)
  }

  private(set) var phase: Phase = .idle
  private(set) var levels: [Float] = VoiceLevels.resting
  private(set) var heard: Heard?
  var failure: Error?

  static private(set) weak var listening: Dictation?

  var active: Bool { phase != .idle }

  @ObservationIgnored private var engine: DictationEngine = .apple
  @ObservationIgnored private var session: VoiceSession?
  @ObservationIgnored private var task: Task<Void, Never>?
  @ObservationIgnored private var done: ((String) -> Void)?
  /// Counts cancels. A task from a recording that was cancelled finds it changed and leaves alone
  /// the session and phase of whatever recording came after.
  @ObservationIgnored private var recording = 0

  isolated deinit {
    cancel()
  }

  func start(into text: Binding<String>) {
    let before = text.wrappedValue

    start { [weak self] heard in
      guard !heard.isEmpty else { return }

      let typed = VoiceTurn.typing(heard, after: before)

      text.wrappedValue = typed
      self?.heard = Heard(count: (self?.heard?.count ?? 0) + 1, before: before, text: typed)
    }
  }

  func revealed(_ shown: Heard) {
    if heard == shown { heard = nil }
  }

  func start(done: @escaping @MainActor (String) -> Void) {
    guard !active else { return }

    let whisper = WhisperStore.shared
    let chosen = whisper.engine

    failure = nil
    levels = VoiceLevels.resting

    if chosen == .whisper, !whisper.usesWhisper {
      failure = WhisperStore.NotInstalled()

      return
    }

    engine = chosen
    self.done = done
    phase = .recording
    Self.listening = self

    let current = recording

    task = Task { [weak self] in await self?.begin(using: chosen, recording: current) }
  }

  private func begin(using chosen: DictationEngine, recording current: Int) async {
    let live = VoiceSession()

    if chosen == .whisper { live.beginCapture() }

    do {
      try await live.start(withPlayback: false, cancellingEcho: false, appleSpeech: chosen == .apple) {
        [weak self] update in
        guard let self, self.phase == .recording else { return }

        if update.level > 0 { self.levels = VoiceLevels.pushing(update.level, onto: self.levels) }
      }

      guard !Task.isCancelled, current == recording else {
        live.stop()

        return
      }

      session = live
    } catch {
      live.stop()

      guard !Task.isCancelled, current == recording else { return }

      cleanup()
      failure = error
    }
  }

  func finish() {
    guard phase == .recording else { return }

    let pendingStart = task
    let chosen = engine
    let deliver = done
    let current = recording

    done = nil
    if Self.listening === self { Self.listening = nil }
    phase = .transcribing(chosen.transcribingLabel)
    levels = VoiceLevels.thinking

    task = Task { [weak self] in
      if let pendingStart {
        await withTaskCancellationHandler {
          await pendingStart.value
        } onCancel: {
          pendingStart.cancel()
        }
      }

      guard let self, !Task.isCancelled, current == self.recording else { return }

      do {
        let said: String

        if let live = self.session {
          switch chosen {
          case .whisper:
            let samples = live.takeSamples()

            live.stop()
            self.session = nil
            said = try await WhisperStore.shared.transcribe(samples: samples)
          case .apple:
            let text = await live.finishSpeech()
            let engineError = live.failure

            live.stop()
            if self.session === live { self.session = nil }

            if text.isEmpty, let engineError { throw engineError }

            said = text
          }
        } else {
          said = ""
        }

        guard !Task.isCancelled, current == self.recording else { return }

        self.cleanup()
        deliver?(said)
      } catch {
        guard !Task.isCancelled, current == self.recording else { return }

        self.cleanup()
        self.failure = error
      }
    }
  }

  func cancel() {
    recording += 1
    task?.cancel()
    task = nil
    done = nil
    cleanup()
  }

  private func cleanup() {
    session?.stop()
    session = nil
    if Self.listening === self { Self.listening = nil }
    phase = .idle
    levels = VoiceLevels.resting
  }
}

struct DictationBar: View {
  let dictation: Dictation
  @State private var eye = MascotEye()

  var body: some View {
    HStack(spacing: 10) {
      MascotMark(look: eye.look, halo: 0)
        .frame(width: 24, height: 24)
        .task(id: dictation.phase) {
          switch dictation.phase {
          case .recording: await eye.wander(scanning: false)
          case .transcribing: await eye.wander(scanning: true)
          case .idle: eye.look(0, 0)
          }
        }

      switch dictation.phase {
      case .recording:
        HStack(spacing: 10) {
          Bars(levels: dictation.levels, color: Palette.accent, width: 3, spacing: 2.5, height: 18)
          Text("Dictating...")
            .font(ChatFont.subheadline.weight(.medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
        }
        .transition(Motion.handOff)
      case .transcribing(let label):
        HStack(spacing: 10) {
          LoadingRing(size: .small)
          Text(label)
            .font(ChatFont.subheadline)
            .foregroundStyle(Palette.muted)
            .lineLimit(1)
        }
        .transition(Motion.handOff)
      case .idle:
        EmptyView()
      }

      Spacer(minLength: 4)

      if dictation.phase == .recording {
        HStack(spacing: 10) {
          Button("Cancel dictation", systemImage: "xmark") { dictation.cancel() }
            .labelStyle(.iconOnly)
            .font(ChatFont.footnote.weight(.semibold))
            .foregroundStyle(Palette.muted)
            .frame(width: 36, height: 36)
            .background(Palette.panelLight, in: .circle)
            .hint("Cancel dictation")

          Button("Finish dictation", systemImage: "checkmark") { dictation.finish() }
            .labelStyle(.iconOnly)
            .font(ChatFont.footnote.weight(.bold))
            .foregroundStyle(Palette.onAccent)
            .frame(width: 36, height: 36)
            .background(Palette.accent, in: .circle)
            .hint("Finish dictation")
        }
        .transition(Motion.handOff)
      }
    }
    .frame(minHeight: 40)
    .padding(.horizontal, 4)
  }
}

private struct DictationFailureAlert: ViewModifier {
  let dictation: Dictation?
  @Environment(\.openURL) private var openURL

  func body(content: Content) -> some View {
    if let dictation {
      content.alert(
        "Couldn't dictate",
        isPresented: Binding(get: { dictation.failure != nil }, set: { if !$0 { dictation.failure = nil } })
      ) {
        if dictation.failure is VoiceSession.MicrophoneOff, let settings = VoiceSession.MicrophoneOff.settings {
          Button("Open Settings") {
            dictation.failure = nil
            openURL(settings)
          }
        }

        Button("OK", role: .cancel) { dictation.failure = nil }
      } message: {
        Text(dictation.failure?.localizedDescription ?? "")
      }
    } else {
      content
    }
  }
}

extension View {
  func dictationFailureAlert(_ dictation: Dictation?) -> some View {
    modifier(DictationFailureAlert(dictation: dictation))
  }
}
