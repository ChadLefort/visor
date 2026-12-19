import AppKit
import SwiftUI
import VisorKit

struct KeyRecorder: View {
  let action: KeyAction
  let take: (String) -> Void
  let cancel: () -> Void
  @State private var chords: [KeyChord] = []
  @State private var problem: String?
  @State private var monitor: Any?
  @State private var wait: Task<Void, Never>?

  var body: some View {
    PopoverPanel {
      PopoverHeading("Type in your key bind")

      Text(chords.isEmpty ? "…" : chords.map(\.macLabel).joined(separator: " "))
        .font(.system(size: 15, weight: .medium))
        .foregroundStyle(chords.isEmpty ? Palette.dim : Palette.text)
        .frame(maxWidth: .infinity, minHeight: 40)
        .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: Space.rowRadius))
        .overlay {
          RoundedRectangle(cornerRadius: Space.rowRadius)
            .strokeBorder(problem == nil ? Palette.accent.opacity(0.6) : Palette.red, lineWidth: 1.5)
        }
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs)
        .accessibilityLabel("New key for \(action.label)")

      PopoverNote(
        problem
          ?? (KeyBindings.takesSequences(action)
            ? "Two keys in a row work too, like g g. Esc cancels." : "Esc cancels."))
    }
    .onAppear(perform: listen)
    .onDisappear(perform: stop)
  }

  private func listen() {
    monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
      MainActor.assumeIsolated { press(event) }

      return nil
    }
  }

  private func stop() {
    wait?.cancel()

    if let monitor { NSEvent.removeMonitor(monitor) }

    monitor = nil
  }

  private func press(_ event: NSEvent) {
    wait?.cancel()

    guard let chord = KeyChord(event) else { return }

    if chord.key == "Escape", !chord.held {
      cancel()

      return
    }

    let pressed = chords + [chord]

    guard KeyBindings.takesSequences(action), pressed.count < KeyBindings.maxChords else {
      finish(pressed)

      return
    }

    chords = pressed
    problem = nil
    wait = Task {
      try? await Task.sleep(for: KeyBindings.sequenceWait)

      if !Task.isCancelled { finish(pressed) }
    }
  }

  private func finish(_ pressed: [KeyChord]) {
    let key = pressed.map(\.text).joined(separator: " ")

    chords = []

    if let why = KeyBindings.problem(action, key) {
      problem = why
    } else {
      take(key)
    }
  }
}
