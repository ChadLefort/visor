import SwiftUI
import VisorKit

@Observable
final class MarkdownFocus {
  struct Shown {
    let id: UUID
    let title: String
    let text: Binding<String>
    let prompt: String
    let limit: Int?
    var mentions: MarkdownMentions?
    let preview: (String) -> AnyView
  }

  static let shared = MarkdownFocus()

  private(set) var shown: Shown?

  private init() {}

  func open(_ next: Shown) { DeskMotion.panel { shown = next } }

  func close() { DeskMotion.panel { shown = nil } }
}

struct MarkdownFocusLayer: View {
  @Environment(MarkdownFocus.self) private var markdownFocus
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    if let shown = markdownFocus.shown {
      MarkdownWritingSurface(shown: shown)
        .id(shown.id)
        .transition(DeskMotion.dialog(still: still))
    }
  }
}

private struct MarkdownWritingSurface: View {
  let shown: MarkdownFocus.Shown
  @Environment(MarkdownFocus.self) private var markdownFocus
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.desktopLayout) private var desktopLayout
  // oxlint-disable-next-line visor/comments -- a Binding kept in an Observable object doesn't invalidate this view when its source changes
  /// The surface keeps its own copy, so Write and Preview always show the same text; each edit is passed back.
  @State private var draft = ""
  @State private var previewing = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selectionRange = NSRange(location: 0, length: 0)
  @State private var pendingFormat: MarkdownFormatAction?
  @State private var editorFocused = false
  @State private var focusRequest = 0
  @FocusState private var typing: Bool

  private static let inset = Space.xxl

  var body: some View {
    VStack(spacing: 0) {
      MarkdownEditorBar(
        title: shown.title, label: shown.title, count: MarkdownLook.count(draft, limit: shown.limit),
        previewing: $previewing, expanded: Binding(get: { true }, set: { if !$0 { markdownFocus.close() } })
      )
      .column(width: desktopLayout.pageWidth)
      .padding(.vertical, Space.sm)

      if !previewing {
        MarkdownFormatBar { action in
          focusRequest += 1
          pendingFormat = action
        }
        .column(width: desktopLayout.pageWidth)
      }

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Group {
        if previewing {
          MarkdownPreviewBody(text: draft, preview: shown.preview, inset: Self.inset).column(
            width: desktopLayout.pageWidth)
        } else {
          MarkdownTextArea(
            text: $draft, selectionRange: $selectionRange, isFocused: $editorFocused, focusTrigger: $typing,
            focusRequest: focusRequest, prompt: shown.prompt, inset: Self.inset, limit: shown.limit,
            formatTrigger: $pendingFormat
          )
          .overlay(alignment: .topTrailing) {
            VimFieldBadge(focused: editorFocused).padding(Space.sm).allowsHitTesting(false)
          }
          .column(width: desktopLayout.pageWidth)
          .vimTextField(TextVimRegistration(kind: .field, multiline: true, styled: true))
        }
      }
      .frame(maxHeight: .infinity)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.bg.ignoresSafeArea())
    .coversPages()
    .mentionMenu()
    .environment(\.markdownMentions, shown.mentions)
    .contentShape(.rect)
    .onKeyPress(.escape) {
      markdownFocus.close()
      return .handled
    }
    .onAppear {
      draft = shown.text.wrappedValue
      focusRequest += 1
    }
    .onChange(of: draft) { _, now in shown.text.wrappedValue = now }
    .onChange(of: editorFocused) { _, now in
      if now { vimFocus.syncResponder() }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(shown.title)
    .accessibilityAddTraits(.isModal)
  }
}

extension View {
  fileprivate func column(width: CGFloat) -> some View {
    frame(maxWidth: width).padding(.horizontal, Space.xxl).frame(maxWidth: .infinity)
  }
}
