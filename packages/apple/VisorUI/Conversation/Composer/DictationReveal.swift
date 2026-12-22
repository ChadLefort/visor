import SwiftUI

struct DictationReveal: View {
  @Environment(\.accessibilityReduceMotion) private var still
  let heard: Dictation.Heard
  let lines: ClosedRange<Int>
  let done: () -> Void
  @State private var progress = 0.0

  var body: some View {
    let words = Self.words(heard)

    Self.text(heard, words)
      .lineLimit(lines)
      .fixedSize(horizontal: false, vertical: true)
      .textRenderer(WordReveal(progress: progress, words: words.count, still: still))
      .frame(maxWidth: .infinity, alignment: .leading)
      .background {
        GeometryReader { box in
          let limit = box.size.height

          Self.text(heard, words)
            .fixedSize(horizontal: false, vertical: true)
            .hidden()
            .onGeometryChange(for: Bool.self) {
              $0.size.height > limit + 0.5
            } action: { overflows in
              // oxlint-disable-next-line visor/comments
              // Past its last line the field scrolls to the end, which the words drawn here can't follow.
              if overflows { done() }
            }
        }
      }
      .onAppear {
        withAnimation(Motion.unfold(still: still)) {
          progress = 1
        } completion: {
          done()
        }
      }
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }

  private static func words(_ heard: Dictation.Heard) -> [String] {
    guard heard.text.hasPrefix(heard.before) else { return [heard.text] }

    var words: [String] = []
    var word = ""

    for character in heard.text.dropFirst(heard.before.count) {
      if !character.isWhitespace, word.last?.isWhitespace == true, word.contains(where: { !$0.isWhitespace }) {
        words.append(word)
        word = ""
      }

      word.append(character)
    }

    return word.isEmpty ? words : words + [word]
  }

  private static func text(_ heard: Dictation.Heard, _ words: [String]) -> Text {
    let start = heard.text.hasPrefix(heard.before) ? Text(heard.before) : Text("")

    return words.enumerated().reduce(start) { text, word in
      Text("\(text)\(Text(word.element).customAttribute(HeardWord(index: word.offset)))")
    }
  }
}

private struct HeardWord: TextAttribute {
  let index: Int
}

private struct WordReveal: TextRenderer {
  var progress: Double
  let words: Int
  let still: Bool

  var animatableData: Double {
    get { progress }
    set { progress = newValue }
  }

  func draw(layout: Text.Layout, in context: inout GraphicsContext) {
    for run in layout.flatMap({ $0 }) {
      guard let word = run[HeardWord.self] else {
        context.draw(run)

        continue
      }

      let shown = shown(word.index)
      var copy = context

      copy.opacity = shown

      if !still { copy.translateBy(x: 0, y: (1 - shown) * 4) }

      copy.draw(run)
    }
  }

  private func shown(_ index: Int) -> Double {
    guard !still, words > 1 else { return min(1, max(0, progress)) }

    let start = Double(index) / Double(words - 1) * 0.4

    return min(1, max(0, (progress - start) / 0.6))
  }
}
