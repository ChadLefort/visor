import Observation
import SwiftUI

/// The composer's mic: on-device dictation into the field, as the web composer's mic does.
@Observable
final class Dictation {
  private(set) var listening = false
  @ObservationIgnored private var listener: Listener?

  func toggle(into text: Binding<String>) {
    if let listener {
      listener.stop()

      return
    }

    let listener = Listener()
    let before = text.wrappedValue

    self.listener = listener
    listening = true

    Task {
      let heard = try? await listener.listen { update in
        Task { @MainActor in
          if !update.text.isEmpty { text.wrappedValue = Self.joined(before, update.text) }
        }
      }

      if let heard, !heard.isEmpty { text.wrappedValue = Self.joined(before, heard) }

      self.listener = nil
      listening = false
    }
  }

  private static func joined(_ before: String, _ heard: String) -> String {
    before.isEmpty || before.hasSuffix(" ") ? before + heard : before + " " + heard
  }
}
