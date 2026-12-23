import SwiftUI
import VisorKit

struct TypedText: View {
  let text: String
  var size: CGFloat = 28
  var tracking: CGFloat = 0.04
  var weight = Font.Weight.semibold
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var shown = 0
  @State private var caret = true
  @State private var typing = false

  @MainActor static private(set) var typedOnce = false

  private static let scaleSteps: [CGFloat] = [1, 0.88, 0.78, 0.68, 0.58]

  var body: some View {
    let letters = Array(text)
    let count = min(shown, letters.count)

    ViewThatFits(in: .horizontal) {
      ForEach(Self.scaleSteps, id: \.self) { scale in
        line(letters: letters, count: count, fontSize: (size * scale).rounded(.down))
          .fixedSize(horizontal: true, vertical: false)
      }

      Text(String(letters.prefix(count)))
        .font(.mono((size * 0.58).rounded(.down), weight: weight))
        .tracking(size * 0.58 * tracking)
        .foregroundStyle(Palette.text)
        .multilineTextAlignment(.center)
        .lineLimit(2)
        .minimumScaleFactor(0.7)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(text)
    .task(id: text) { await type(letters) }
  }

  private func line(letters: [Character], count: Int, fontSize: CGFloat) -> some View {
    Text(String(letters))
      .hidden()
      .overlay(alignment: .leading) {
        HStack(spacing: 0) {
          Text(String(letters.prefix(count)))
          Rectangle()
            .fill(Palette.accent)
            .frame(width: Caret.size(fontSize).width, height: Caret.size(fontSize).height)
            .padding(.leading, Caret.gap(fontSize))
            .opacity(caret ? 1 : 0)
        }
        .fixedSize()
      }
      .padding(.trailing, -fontSize * tracking)
      .font(.mono(fontSize, weight: weight))
      .tracking(fontSize * tracking)
      .foregroundStyle(Palette.text)
      .lineLimit(1)
  }

  private func type(_ letters: [Character]) async {
    guard !reduceMotion, !Self.typedOnce || typing else {
      shown = letters.count
      caret = false

      return
    }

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
