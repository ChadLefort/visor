import SwiftUI
import VisorKit

protocol TranscriptShowing: TranscriptScrolling {
  func show(_ id: String)
  func scroll(by motion: VimMotion)
  func focusTranscript()
}

struct ConversationOutlineRail: View {
  let model: ConversationModel
  let scroll: TranscriptScroll
  let pane: CGFloat
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.desktopLayout) private var desktopLayout

  var body: some View {
    let marks = model.outlineMarks

    if marks.count > 1 {
      OutlineTicks(marks: marks, scroll: scroll)
        .frame(width: Tick.side, height: min(CGFloat(marks.count) * Tick.side, Tick.railHeight))
        .scrollEdgeFades()
        .padding(.vertical, Space.xxs)
        .controlGlass(in: .capsule)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Conversation outline")
        .padding(.trailing, inset)
    }
  }

  private var inset: CGFloat {
    let column = ReadingColumn.width(
      in: max(pane - ReadingColumn.side * 2, 0), widening: ReadingColumn.widening(focusing: keyboard.focusing),
      pageWidth: desktopLayout.pageWidth)
    let gutter = (pane - column) / 2

    return min(max((gutter - Tick.side) / 2, Space.xxs), Space.md)
  }
}

private struct OutlineTicks: View {
  let marks: [OutlineMark]
  let scroll: TranscriptScroll

  var body: some View {
    let current = scroll.atLatest ? marks.last?.id : (scroll.readingMark ?? marks.first?.id)

    ScrollViewReader { reader in
      ScrollView(.vertical, showsIndicators: false) {
        VStack(spacing: 0) {
          ForEach(marks) { mark in
            Tick(kind: mark.kind, label: mark.label, current: mark.id == current) {
              (scroll.owner as? any TranscriptShowing)?.show(mark.id)
            }
            .id(mark.id)
          }
        }
      }
      .onChange(of: current) { _, mark in
        if let mark { reader.scrollTo(mark, anchor: .center) }
      }
    }
  }
}

private struct Tick: View {
  static let side: CGFloat = 24
  static let railHeight: CGFloat = 120

  let kind: OutlineMark.Kind
  let label: String
  let current: Bool
  let action: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: action) {
      mark.frame(width: Self.side, height: Self.side).contentShape(.rect)
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .hint(label)
    .accessibilityAddTraits(current ? .isSelected : [])
  }

  private var mark: some View {
    let color = current || hovering ? Palette.text : kind == .stage ? Palette.muted : Palette.dim

    return Capsule().fill(color).frame(width: current ? 12 : kind == .stage ? 10 : 8, height: 2)
  }
}
