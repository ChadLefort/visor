import SwiftUI

struct MarkdownComposer<Preview: View>: View {
  @Binding var text: String
  let prompt: String
  let busy: Bool
  var sendTitle = "Comment"
  var sendsEmpty = false
  var focused: FocusState<Bool>.Binding
  var title: String?
  var height: CGFloat = 120
  @ViewBuilder let preview: (String) -> Preview
  let send: () -> Void
  @State private var previewing = false
  @State private var expanded = false
  @State private var selection: TextSelection?

  private var fieldHeight: CGFloat { expanded ? max(height * 2, 560) : height }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        if let title {
          Text(title).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text)
            .accessibilityAddTraits(.isHeader)
        }

        Spacer(minLength: Space.sm)

        ModeSwitch(previewing: $previewing)

        if title != nil { ExpandButton(expanded: $expanded) }
      }

      box

      HStack {
        Spacer()

        Button(sendTitle, action: send)
          .buttonStyle(BoardButtonStyle(prominent: true, height: ToolbarButtonStyle.height))
          .keyboardShortcut(.return, modifiers: .command)
          .disabled(busy || !sendsEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
  }

  private var box: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 2) {
        ForEach(MarkdownFormat.allCases, id: \.self) { format in
          Button {
            apply(format)
          } label: {
            format.glyph.frame(width: 32, height: 32).contentShape(.rect)
          }
          .buttonStyle(HoverRowStyle(radius: 8))
          .foregroundStyle(Palette.muted)
          .help(format.title)
          .accessibilityLabel(format.title)
        }
        .disabled(previewing)

        Spacer(minLength: 0)
      }
      .padding(.horizontal, Space.xs)
      .frame(height: 44)

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Group {
        if previewing {
          preview(text)
            .font(.system(size: 14.5))
            .frame(maxWidth: .infinity, minHeight: fieldHeight, alignment: .topLeading)
            .padding(Space.md)
        } else {
          TextEditor(text: $text, selection: $selection)
            .font(.mono(14))
            .scrollContentBackground(.hidden)
            .focused(focused)
            .frame(height: fieldHeight)
            .padding(.horizontal, Space.sm)
            .padding(.vertical, Space.md)
            .overlay(alignment: .topLeading) {
              if text.isEmpty {
                Text(prompt).font(.mono(14)).foregroundStyle(Palette.dim)
                  .padding(.horizontal, Space.sm + 5).padding(.vertical, Space.md)
                  .allowsHitTesting(false)
              }
            }
        }
      }
    }
    .windowSurface(Palette.bg, in: .rect(cornerRadius: Space.sm))
    .overlay { RoundedRectangle(cornerRadius: Space.sm).strokeBorder(Palette.border) }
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
    focused.wrappedValue = true
  }
}

private struct ModeSwitch: View {
  @Binding var previewing: Bool

  var body: some View {
    HStack(spacing: 2) {
      ForEach([false, true], id: \.self) { mode in
        let chosen = mode == previewing

        Button(mode ? "Preview" : "Write") { previewing = mode }
          .buttonStyle(.plain)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(chosen ? Palette.text : Palette.muted)
          .padding(.horizontal, Space.sm)
          .frame(height: 28)
          .background(chosen ? Palette.panelLight : .clear, in: .rect(cornerRadius: 4))
          .contentShape(.rect(cornerRadius: 4))
          .accessibilityAddTraits(chosen ? .isSelected : [])
      }
    }
    .padding(2)
    .windowSurface(Palette.bg, in: .rect(cornerRadius: 8))
    .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Mode")
  }
}

private enum MarkdownFormat: CaseIterable {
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
