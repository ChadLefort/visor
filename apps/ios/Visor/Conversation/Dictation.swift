import Observation
import SwiftUI
import VisorKit

/// On-device dictation, as the web composer's mic does: into the composer's field as it's heard, or
/// into a terminal once it's done. It stops on its own after a pause once something was said, or
/// with another tap.
@Observable
final class Dictation {
  private(set) var listening = false
  /// Why the last go didn't start, until the owner's seen it.
  var failure: Error?
  @ObservationIgnored private var run: Task<Void, Never>?
  @ObservationIgnored private var done: ((String) -> Void)?

  /// Dictates into a field, each word shown as it's heard.
  func toggle(into text: Binding<String>) {
    let before = text.wrappedValue

    toggle(heard: { text.wrappedValue = VoiceTurn.typing($0, after: before) })
  }

  /// Starts listening, handing what's heard so far to `heard` and all of it to `done` once it
  /// stops, or stops when it's already listening.
  func toggle(
    heard: @escaping @MainActor @Sendable (String) -> Void = { _ in },
    done: @escaping @MainActor (String) -> Void = { _ in }
  ) {
    if let run { return run.cancel() }

    self.done = done
    listening = true
    run = Task {
      let session = VoiceSession()

      defer {
        session.stop()
        listening = false
        run = nil
      }

      do {
        try await session.start { if !$0.text.isEmpty { heard($0.text) } }
      } catch {
        if !Task.isCancelled { failure = error }

        return
      }

      let said =
        switch await session.turn(.dictation) {
        case .said(let text): text
        default: session.take()
        }

      self.done?(said)
    }
  }

  /// Stops listening and drops what was heard, as when the terminal goes.
  func cancel() {
    done = nil
    run?.cancel()
  }
}

/// Says why dictation didn't start, with the way to iOS Settings when the microphone is off.
private struct DictationFailureAlert: ViewModifier {
  let dictation: Dictation
  @Environment(\.openURL) private var openURL

  func body(content: Content) -> some View {
    content.alert("Couldn't dictate", isPresented: .constant(dictation.failure != nil)) {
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
  }
}

extension View {
  func dictationFailureAlert(_ dictation: Dictation) -> some View {
    modifier(DictationFailureAlert(dictation: dictation))
  }
}
