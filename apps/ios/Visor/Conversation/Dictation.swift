import Observation
import SwiftUI

/// The composer's mic: on-device dictation into the field, as the web composer's mic does. It stops on
/// its own after a pause once something was said, or with another tap.
@Observable
final class Dictation {
  private(set) var listening = false
  @ObservationIgnored private var engine: VoiceEngine?
  @ObservationIgnored private var watching: Task<Void, Never>?

  /// How long a pause after words ends dictation.
  static let pause: TimeInterval = 1.6

  func toggle(into text: Binding<String>) {
    if listening { return finish() }

    let engine = VoiceEngine()
    let before = text.wrappedValue

    self.engine = engine
    listening = true

    watching = Task {
      do {
        try await engine.start { update in
          Task { @MainActor in
            if !update.text.isEmpty { text.wrappedValue = Self.joined(before, update.text) }
          }
        }
      } catch {
        return finish()
      }

      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(200))

        if !engine.heard.isEmpty, engine.sinceWords > Self.pause { return finish() }
      }
    }
  }

  private func finish() {
    watching?.cancel()
    engine?.stop()
    engine = nil
    listening = false
  }

  private static func joined(_ before: String, _ heard: String) -> String {
    before.isEmpty || before.hasSuffix(" ") ? before + heard : before + " " + heard
  }
}
