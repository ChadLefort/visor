import SwiftUI

enum MarkdownFormat: CaseIterable {
  case heading, bold, italic, strike, code, link, bullets, numbers, tasks, quote, codeBlock

  enum Edit {
    case wrap(String, String)
    case line(String)
  }

  var edit: Edit {
    switch self {
    case .heading: .line("### ")
    case .bold: .wrap("**", "**")
    case .italic: .wrap("_", "_")
    case .strike: .wrap("~~", "~~")
    case .code: .wrap("`", "`")
    case .link: .wrap("[", "](url)")
    case .bullets: .line("- ")
    case .numbers: .line("1. ")
    case .tasks: .line("- [ ] ")
    case .quote: .line("> ")
    case .codeBlock: .wrap("\n```\n", "\n```\n")
    }
  }

  var title: String {
    switch self {
    case .heading: "Heading"
    case .bold: "Bold"
    case .italic: "Italic"
    case .strike: "Strikethrough"
    case .code: "Code"
    case .link: "Link"
    case .bullets: "Bulleted list"
    case .numbers: "Numbered list"
    case .tasks: "Task list"
    case .quote: "Quote"
    case .codeBlock: "Code block"
    }
  }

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
  @Binding var text: String
  @Binding var selection: TextSelection?
  let done: () -> Void

  var body: some View {
    HStack(spacing: 2) {
      ForEach(MarkdownFormat.allCases, id: \.self) { format in
        Button {
          apply(format)
        } label: {
          format.glyph.frame(width: 30, height: 30).contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle(radius: 8))
        .foregroundStyle(Palette.muted)
        .hint(format.title)
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.xxs)
    .frame(height: 38)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Formatting")
  }

  private var selected: Range<String.Index> {
    if case .selection(let range) = selection?.indices, range.upperBound <= text.endIndex { return range }

    return text.endIndex..<text.endIndex
  }

  private func apply(_ format: MarkdownFormat) {
    let range = selected

    switch format.edit {
    case .wrap(let open, let close):
      let inner = String(text[range])

      text.replaceSubrange(range, with: open + inner + close)
    case .line(let prefix):
      let start = text[..<range.lowerBound].lastIndex(of: "\n").map { text.index(after: $0) } ?? text.startIndex

      text.insert(contentsOf: prefix, at: start)
    }

    selection = nil
    done()
  }
}
