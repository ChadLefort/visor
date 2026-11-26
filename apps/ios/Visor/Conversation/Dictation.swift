import AVFAudio
import Observation
import SwiftUI
import VisorKit

/// Records dictation on demand using the chosen speech engine (Apple or local Whisper) until the
/// owner taps Done or Cancel, exposing live waveform levels and a transcribing state.
@Observable
final class Dictation {
  enum Phase: Equatable {
    case idle
    case recording
    case transcribing(String)
  }

  private struct Problem: LocalizedError {
    let message: String
    var errorDescription: String? { message }
  }

  private(set) var phase: Phase = .idle
  private(set) var levels: [Float] = VoiceLevels.resting
  var failure: Error?

  var active: Bool { phase != .idle }

  @ObservationIgnored private var engine: DictationEngine = .apple
  @ObservationIgnored private var recorder: PCMRecorder?
  @ObservationIgnored private var session: VoiceSession?
  @ObservationIgnored private var task: Task<Void, Never>?
  @ObservationIgnored private var done: ((String) -> Void)?

  func start(into text: Binding<String>) {
    let before = text.wrappedValue

    start { heard in
      guard !heard.isEmpty else { return }

      text.wrappedValue = VoiceTurn.typing(heard, after: before)
    }
  }

  func start(done: @escaping @MainActor (String) -> Void) {
    guard !active else { return }

    let chosen = WhisperStore.shared.engine

    failure = nil
    levels = VoiceLevels.resting

    if chosen == .whisper, WhisperStore.shared.activeModel == nil {
      failure = WhisperStore.NotInstalled()

      return
    }

    engine = chosen
    self.done = done
    phase = .recording

    task = Task { await begin(using: chosen) }
  }

  private func begin(using chosen: DictationEngine) async {
    do {
      switch chosen {
      case .whisper:
        guard await AVAudioApplication.requestRecordPermission() else { throw VoiceSession.MicrophoneOff() }

        guard !Task.isCancelled else { return }

        let capture = PCMRecorder()

        try capture.start { [weak self] level in
          Task { @MainActor in
            guard let self, self.phase == .recording else { return }

            self.levels = VoiceLevels.pushing(level, onto: self.levels)
          }
        }
        recorder = capture
      case .apple:
        let live = VoiceSession()

        try await live.start(withPlayback: false, appleSpeech: true) { [weak self] update in
          guard let self, self.phase == .recording else { return }

          if update.level > 0 { self.levels = VoiceLevels.pushing(update.level, onto: self.levels) }
        }

        guard !Task.isCancelled else {
          live.stop()

          return
        }

        session = live
      }
    } catch {
      cleanup()

      if !Task.isCancelled { failure = error }
    }
  }

  func finish() {
    guard phase == .recording else { return }

    let pendingStart = task
    let chosen = engine
    let deliver = done

    done = nil
    phase = .transcribing(chosen.transcribingLabel)
    levels = VoiceLevels.thinking

    task = Task {
      await pendingStart?.value

      guard !Task.isCancelled else {
        cleanup()

        return
      }

      do {
        let said: String

        switch chosen {
        case .whisper:
          let samples = recorder?.finish() ?? []

          recorder = nil
          said = try await WhisperStore.shared.transcribe(samples: samples)
        case .apple:
          if let live = session {
            let text = await live.finishSpeech()
            let engineError = live.failure

            live.stop()
            session = nil

            if text.isEmpty, let engineError { throw engineError }

            said = text
          } else {
            said = ""
          }
        }

        guard !Task.isCancelled else {
          cleanup()

          return
        }

        cleanup()
        deliver?(said)
      } catch {
        cleanup()

        if !Task.isCancelled { failure = Problem(message: error.localizedDescription) }
      }
    }
  }

  func cancel() {
    task?.cancel()
    task = nil
    done = nil
    cleanup()
  }

  private func cleanup() {
    recorder?.cancel()
    recorder = nil
    session?.stop()
    session = nil
    phase = .idle
    levels = VoiceLevels.resting
  }
}

/// Replaces the composer's action row or the terminal's key bar while dictating: Sentinel looking
/// around, live level bars, Cancel and Done, then a transcribing spinner until the text lands.
struct DictationBar: View {
  let dictation: Dictation
  @State private var eye = SentinelEye()

  var body: some View {
    HStack(spacing: 10) {
      SentinelMark(look: eye.look, halo: 0)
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
        Bars(levels: dictation.levels, color: Palette.accent, width: 3, spacing: 2.5, height: 18)
        Text("Dictating...")
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
      case .transcribing(let label):
        ProgressView().controlSize(.small).tint(Palette.accent)
        Text(label)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
      case .idle:
        EmptyView()
      }

      Spacer(minLength: 4)

      if dictation.phase == .recording {
        Button("Cancel dictation", systemImage: "xmark") { dictation.cancel() }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.semibold))
          .foregroundStyle(Palette.muted)
          .frame(width: 36, height: 36)
          .background(Palette.panelLight, in: .circle)

        Button("Finish dictation", systemImage: "checkmark") { dictation.finish() }
          .labelStyle(.iconOnly)
          .font(.footnote.weight(.bold))
          .foregroundStyle(Palette.onAccent)
          .frame(width: 36, height: 36)
          .background(Palette.accent, in: .circle)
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
