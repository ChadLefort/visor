import Observation
import SwiftUI
import VisorKit

/// Stops on its own after a pause once something was said.
@Observable
final class Dictation {
  private(set) var listening = false
  var failure: Error?
  @ObservationIgnored private var run: Task<Void, Never>?
  @ObservationIgnored private var done: ((String) -> Void)?

  func toggle(into text: Binding<String>) {
    let before = text.wrappedValue

    toggle(heard: { text.wrappedValue = VoiceTurn.typing($0, after: before) })
  }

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

  func cancel() {
    done = nil
    run?.cancel()
  }
}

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
