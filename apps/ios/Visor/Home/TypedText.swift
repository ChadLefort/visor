import SwiftUI

/// Text that types out a letter at a time in monospace with the accent's block caret after it, as the
/// web's `TypedText` does: 110 ms a letter, then the caret blinks twice and goes. The line keeps its
/// whole width from the start, so typing never moves it.
struct TypedText: View {
  let text: String
  var size: CGFloat = 28
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = 0
  @State private var caret = true

  private static let letter = Duration.milliseconds(110)

  var body: some View {
    let letters = Array(text)
    let count = min(shown, letters.count)

    HStack(spacing: 0) {
      Text(String(letters.prefix(count)))
      Rectangle()
        .fill(Palette.accent)
        .frame(width: size * 0.55, height: size * 0.95)
        .padding(.leading, size * 0.08)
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
    guard !reduceMotion else {
      shown = letters.count
      caret = false

      return
    }

    // A greeting that gains the owner's name goes on from what's typed instead of starting over.
    if shown >= letters.count || !text.hasPrefix(String(letters.prefix(shown))) { shown = 0 }

    caret = true

    while shown < letters.count {
      try? await Task.sleep(for: Self.letter)

      guard !Task.isCancelled else { return }

      shown += 1
    }

    for lit in [false, true, false] {
      try? await Task.sleep(for: .milliseconds(400))

      guard !Task.isCancelled else { return }

      caret = lit
    }
  }
}
