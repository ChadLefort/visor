import AppKit
import SwiftUI
import VisorKit

enum MarkdownEditorHeight {
  case grows(min: CGFloat, max: CGFloat)
  case fills
}

enum MarkdownLook {
  static let lineSpacing: CGFloat = 6
  static let barHeight: CGFloat = 39

  static func count(_ text: String, limit: Int?) -> (shown: String, over: Bool)? {
    guard let limit else { return nil }

    let typed = text.utf16.count

    return ("\(typed.formatted()) / \(limit.formatted())", typed > limit)
  }

  static func textHeight(_ text: String, width: CGFloat, size: CGFloat = FieldLook.size) -> CGFloat {
    let style = NSMutableParagraphStyle()

    style.lineSpacing = lineSpacing

    let shown = text.isEmpty || text.hasSuffix("\n") ? text + " " : text
    let bounds = (shown as NSString).boundingRect(
      with: CGSize(width: max(width - FieldLook.lineInset * 2, 1), height: .greatestFiniteMagnitude),
      options: [.usesLineFragmentOrigin, .usesFontLeading],
      attributes: [.font: NSFont.systemFont(ofSize: size), .paragraphStyle: style])

    return ceil(bounds.height)
  }
}

struct MarkdownEditor<Preview: View>: View {
  let title: String?
  @Binding var text: String
  let prompt: String
  let limit: Int?
  let height: MarkdownEditorHeight
  let expands: Bool
  let focused: FocusState<Bool>.Binding?
  let preview: (String) -> Preview
  @State private var previewing: Bool
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selectionRange = NSRange(location: 0, length: 0)
  @State private var pendingFormat: MarkdownFormatAction?
  @State private var editorFocused = false
  @State private var focusRequest = 0
  @State private var width: CGFloat = 0
  @State private var id = UUID()
  @FocusState private var typing: Bool
  @Environment(MarkdownFocus.self) private var markdownFocus
  @Environment(\.markdownMentions) private var mentions
  @Environment(Keyboard.self) private var keyboard

  init(
    _ title: String?, text: Binding<String>, prompt: String, limit: Int? = nil,
    height: MarkdownEditorHeight = .grows(min: 160, max: 520), expands: Bool = true,
    defaultPreview: Bool = false, focused: FocusState<Bool>.Binding? = nil,
    @ViewBuilder preview: @escaping (String) -> Preview
  ) {
    self.title = title
    _text = text
    self.prompt = prompt
    self.limit = limit
    self.height = height
    self.expands = expands
    _previewing = State(initialValue: defaultPreview)
    self.focused = focused
    self.preview = preview
  }

  private var focus: FocusState<Bool>.Binding { focused ?? $typing }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      MarkdownEditorBar(
        title: title, label: title ?? prompt, count: MarkdownLook.count(text, limit: limit), previewing: $previewing,
        expanded: expands ? expanded : nil)

      field
    }
    .onDisappear {
      if markdownFocus.shown?.id == id { markdownFocus.close() }
    }
  }

  private var expanded: Binding<Bool> {
    Binding {
      markdownFocus.shown?.id == id
    } set: { open in
      if open {
        markdownFocus.open(
          MarkdownFocus.Shown(
            id: id, title: title ?? prompt, text: $text, prompt: prompt, limit: limit, mentions: mentions,
            preview: { AnyView(preview($0)) }))
      } else {
        markdownFocus.close()
      }
    }
  }

  private var field: some View {
    let shape = RoundedRectangle(cornerRadius: FieldLook.radius, style: .continuous)
    let writing = editorFocused && !previewing
    let vimMode: PromptMode? = writing && keyboard.preferences.vim ? TextVim.shared.mode : nil

    return Group {
      if previewing {
        MarkdownPreviewBody(text: text, preview: preview)
      } else {
        VStack(spacing: 0) {
          ScrollView(.horizontal) {
            MarkdownFormatBar { action in
              focusRequest += 1
              pendingFormat = action
            }
          }
          .scrollIndicators(.never)
          .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
          Rectangle().fill(Palette.borderSubtle).frame(height: 1)
          MarkdownTextArea(
            text: $text, selectionRange: $selectionRange, isFocused: $editorFocused, focusTrigger: focus,
            focusRequest: focusRequest, prompt: prompt, inset: Space.sm, limit: limit, formatTrigger: $pendingFormat)
        }
      }
    }
    .frame(height: fixedHeight)
    .frame(maxWidth: .infinity, maxHeight: fixedHeight == nil ? .infinity : nil, alignment: .topLeading)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .fieldChrome(focused: writing, vimMode: vimMode)
    .clipShape(shape)
    .vimFieldChrome(focused: writing, in: shape, multiline: true, badge: .topTrailing)
    .mentionMenu()
  }

  private var fixedHeight: CGFloat? {
    guard case .grows(let least, let most) = height else { return nil }

    let text = MarkdownLook.textHeight(text, width: width - Space.sm * 2) + Space.sm * 2

    return min(max(text + MarkdownLook.barHeight + 1, least), most)
  }
}

extension MarkdownEditor where Preview == MarkdownText {
  init(
    _ title: String?, text: Binding<String>, prompt: String, limit: Int? = nil,
    height: MarkdownEditorHeight = .grows(min: 160, max: 520), expands: Bool = true,
    defaultPreview: Bool = false, focused: FocusState<Bool>.Binding? = nil
  ) {
    self.init(
      title, text: text, prompt: prompt, limit: limit, height: height, expands: expands,
      defaultPreview: defaultPreview, focused: focused
    ) {
      MarkdownText(text: $0)
    }
  }
}

struct MarkdownEditorBar: View {
  let title: String?
  let label: String
  let count: (shown: String, over: Bool)?
  @Binding var previewing: Bool
  let expanded: Binding<Bool>?

  var body: some View {
    ViewThatFits(in: .horizontal) {
      bar(counted: true)
      bar(counted: count?.over == true)
    }
  }

  private func bar(counted: Bool) -> some View {
    HStack(spacing: Space.sm) {
      if let title {
        Text(title)
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .accessibilityAddTraits(.isHeader)
      }

      Spacer(minLength: Space.sm)

      if counted, let count {
        Text(count.shown)
          .font(.system(size: 12))
          .monospacedDigit()
          .foregroundStyle(count.over ? Palette.red : Palette.dim)
          .fixedSize()
      }

      DeskSegments(
        label: "\(label) view", selection: $previewing, choices: [(false, "Write"), (true, "Preview")], tabs: true)

      if let expanded { ExpandButton(expanded: expanded) }
    }
  }
}

struct MarkdownTextArea: View {
  @Binding var text: String
  @Binding var selectionRange: NSRange
  @Binding var isFocused: Bool
  var focusTrigger: FocusState<Bool>.Binding? = nil
  var focusRequest = 0
  let prompt: String
  let inset: CGFloat
  var size = FieldLook.size
  var limit: Int? = nil
  var formatTrigger: Binding<MarkdownFormatAction?>? = nil
  @Environment(\.markdownMentions) private var mentions
  @State private var mentionTyping = MentionTyping()

  var body: some View {
    MarkdownTextView(
      text: $text, selectionRange: $selectionRange, isFocused: $isFocused, focusTrigger: focusTrigger,
      focusRequest: focusRequest, placeholder: prompt, mode: .markdown, baseSize: size,
      lineSpacing: MarkdownLook.lineSpacing,
      inset: EdgeInsets(top: inset, leading: inset, bottom: inset, trailing: inset), expandsToFill: true,
      maxLength: limit, submitsOnReturn: false, accessibilityLabelText: prompt, formatTrigger: formatTrigger,
      mentionTyping: mentions == nil ? nil : mentionTyping
    )
    .mentionSpot(mentionTyping)
    .onChange(of: isFocused) { if !isFocused { mentionTyping.close() } }
  }
}

struct MarkdownPreviewBody<Preview: View>: View {
  let text: String
  let preview: (String) -> Preview
  var inset = Space.md

  var body: some View {
    ScrollView {
      Group {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
          Text("Nothing to preview.").foregroundStyle(Palette.dim)
        } else {
          preview(text)
        }
      }
      .font(.system(size: 15))
      .textSelection(.enabled)
      .frame(maxWidth: .infinity, alignment: .topLeading)
      .padding(inset)
    }
    .scrollEdgeFades()
  }
}
