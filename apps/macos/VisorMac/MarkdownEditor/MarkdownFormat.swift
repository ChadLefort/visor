import SwiftUI
import VisorKit

extension MarkdownFormatAction {
  @ViewBuilder var glyph: some View {
    switch self {
    case .heading: Text("H\u{2082}").font(.system(size: 16, weight: .semibold))
    case .bold: Text("B").font(.system(size: 16, weight: .bold))
    case .italic: Text("I").font(.system(size: 16).italic())
    case .strike: Text("S").font(.system(size: 16)).strikethrough()
    case .code: Image(systemName: "chevron.left.forwardslash.chevron.right").font(.system(size: 14))
    case .link: Image(systemName: "link").font(.system(size: 15))
    case .bullets: Image(systemName: "list.bullet").font(.system(size: 15))
    case .numbers: Image(systemName: "list.number").font(.system(size: 15))
    case .tasks: Image(systemName: "checklist").font(.system(size: 15))
    case .quote: Image(systemName: "quote.opening").font(.system(size: 14))
    case .codeBlock: Image(systemName: "curlybraces.square").font(.system(size: 15))
    }
  }
}

struct MarkdownFormatBar: View {
  let apply: (MarkdownFormatAction) -> Void
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    HStack(spacing: 2) {
      ForEach(MarkdownFormatAction.allCases, id: \.self) { format in
        Button {
          apply(format)
        } label: {
          format.glyph.frame(width: 30, height: 30).contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle(radius: 8))
        .foregroundStyle(Palette.muted)
        .hint(hint(for: format))
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.xxs)
    .frame(height: 38)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Formatting")
  }

  private func hint(for format: MarkdownFormatAction) -> String {
    guard let keyAction = format.keyAction, let label = keyboard.preferences.keys.labels(keyAction).first else {
      return format.title
    }

    return "\(format.title) (\(label))"
  }
}
