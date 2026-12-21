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
    let preview: (String) -> AnyView
  }

  static let shared = MarkdownFocus()

  private(set) var shown: Shown?

  private init() {}

  func open(_ next: Shown) { DeskMotion.panel { shown = next } }

  func close() { DeskMotion.panel { shown = nil } }
}

struct MarkdownFocusLayer: View {
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    if let shown = MarkdownFocus.shared.shown {
      MarkdownWritingSurface(shown: shown)
        .id(shown.id)
        .transition(DeskMotion.dialog(still: still))
    }
  }
}

private struct MarkdownWritingSurface: View {
  let shown: MarkdownFocus.Shown
  // oxlint-disable-next-line visor/comments -- a Binding kept in an Observable object doesn't invalidate this view when its source changes
  /// The surface keeps its own copy, so Write and Preview always show the same text; each edit is passed back.
  @State private var draft = ""
  @State private var previewing = false
  @State private var selection: TextSelection?
  @FocusState private var typing: Bool

  private static let inset = Space.xxl

  var body: some View {
    VStack(spacing: 0) {
      MarkdownEditorBar(
        title: shown.title, label: shown.title, count: MarkdownLook.count(draft, limit: shown.limit),
        previewing: $previewing, expanded: Binding(get: { true }, set: { if !$0 { MarkdownFocus.shared.close() } })
      )
      .column()
      .padding(.vertical, Space.sm)

      if !previewing {
        MarkdownFormatBar(text: $draft, selection: $selection) { typing = true }.column()
      }

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Group {
        if previewing {
          MarkdownPreviewBody(text: draft, preview: shown.preview, inset: Self.inset).column()
        } else {
          MarkdownTextArea(text: $draft, selection: $selection, prompt: shown.prompt, inset: Self.inset)
            .focused($typing)
            .overlay(alignment: .topTrailing) {
              VimFieldBadge(focused: typing).padding(Space.sm).allowsHitTesting(false)
            }
            .column()
            .vimTextField(TextVimRegistration(kind: .field, multiline: true, styled: true))
        }
      }
      .frame(maxHeight: .infinity)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.bg.ignoresSafeArea())
    .contentShape(.rect)
    .onKeyPress(.escape) {
      MarkdownFocus.shared.close()
      return .handled
    }
    .onAppear {
      draft = shown.text.wrappedValue
      typing = true
    }
    .onChange(of: draft) { _, now in shown.text.wrappedValue = now }
    .onChange(of: typing) { _, now in
      if now { VimFocus.shared.syncResponder() }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(shown.title)
    .accessibilityAddTraits(.isModal)
  }
}

extension View {
  fileprivate func column() -> some View {
    frame(maxWidth: DesktopLayout.shared.pageWidth).padding(.horizontal, Space.xxl).frame(maxWidth: .infinity)
  }
}
