import SwiftUI
import VisorKit

/// Text that types out a letter at a time in monospace with the accent's block caret after it, as the
/// web's `TypedText` does: a letter at `TypingPace`, then the caret blinks twice and goes. The line keeps its
/// whole width from the start, so typing never moves it. It types only once a launch; later it shows whole.
struct TypedText: View {
  let text: String
  var size: CGFloat = 28
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = 0
  @State private var caret = true
  /// Partway through, as when the greeting gains the owner's name or the screen is left mid-line.
  @State private var typing = false

  /// Whether a greeting has typed out since the app launched; it stands still after that.
  @MainActor static private(set) var typedOnce = false

  var body: some View {
    let letters = Array(text)
    let count = min(shown, letters.count)

    HStack(spacing: 0) {
      Text(String(letters.prefix(count)))
      Rectangle()
        .fill(Palette.accent)
        .frame(width: Caret.size(size).width, height: Caret.size(size).height)
        .padding(.leading, Caret.gap(size))
        .opacity(caret ? 1 : 0)
      Text(String(letters.dropFirst(count))).hidden()
    }
    // The same face, size and weight as the screens' large titles.
    .font(.mono(size, weight: .semibold))
    .tracking(size * 0.04)
    .foregroundStyle(Palette.text)
    .lineLimit(1)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(text)
    .task(id: text) { await type(letters) }
  }

  private func type(_ letters: [Character]) async {
    guard !reduceMotion, !Self.typedOnce || typing else {
      shown = letters.count
      caret = false

      return
    }

    // A greeting that gains the owner's name goes on from what's typed instead of starting over.
    if shown >= letters.count || !text.hasPrefix(String(letters.prefix(shown))) { shown = 0 }

    caret = true
    typing = true

    while shown < letters.count {
      try? await Task.sleep(for: TypingPace.letter)

      guard !Task.isCancelled else { return }

      shown += 1
    }

    typing = false
    Self.typedOnce = true

    for lit in [false, true, false] {
      try? await Task.sleep(for: .milliseconds(400))

      guard !Task.isCancelled else { return }

      caret = lit
    }
  }
}
