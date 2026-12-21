import SwiftUI
import VisorKit

protocol TranscriptShowing: TranscriptScrolling {
  func show(_ id: String)
}

struct ConversationOutlineRail: View {
  let model: ConversationModel
  let scroll: TranscriptScroll
  let pane: CGFloat

  var body: some View {
    let marks = ConversationOutline.marks(model.items, stages: model.ticket?.stages ?? [])

    let earlier = model.hasEarlier || model.loadingEarlier
    let current = current(marks)

    if marks.count > 1 || earlier {
      ScrollViewReader { reader in
        ScrollView(.vertical, showsIndicators: false) {
          VStack(spacing: 0) {
            if earlier {
              Tick(kind: nil, label: "Show earlier messages", current: false) { model.loadEarlier() }
                .disabled(model.loadingEarlier)
            }

            ForEach(marks) { mark in
              Tick(kind: mark.kind, label: mark.label, current: mark.id == current) {
                (scroll.owner as? any TranscriptShowing)?.show(mark.id)
              }
              .id(mark.id)
            }
          }
        }
        .frame(width: Tick.side, height: min(CGFloat(marks.count + (earlier ? 1 : 0)) * Tick.side, Tick.railHeight))
        .padding(.vertical, Space.xxs)
        .controlGlass(in: .capsule)
        .onChange(of: current) { _, mark in
          if let mark { reader.scrollTo(mark, anchor: .center) }
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Conversation outline")
      .padding(.trailing, inset)
    }
  }

  private var inset: CGFloat {
    let gutter = (pane - ReadingColumn.width(in: max(pane - ReadingColumn.side * 2, 0))) / 2

    return min(max((gutter - Tick.side) / 2, Space.xxs), Space.md)
  }

  private func current(_ marks: [OutlineMark]) -> String? {
    guard !scroll.atLatest, let reading = scroll.readingRow,
      let line = model.items.firstIndex(where: { $0.id == reading })
    else { return marks.last?.id }

    let above = Set(model.items[...line].map(\.id))

    return marks.last { above.contains($0.id) }?.id ?? marks.first?.id
  }
}

private struct Tick: View {
  static let side: CGFloat = 24
  static let railHeight: CGFloat = 120

  let kind: OutlineMark.Kind?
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
    .help(label)
    .accessibilityLabel(label)
    .accessibilityAddTraits(current ? .isSelected : [])
  }

  @ViewBuilder private var mark: some View {
    let color = current || hovering ? Palette.text : kind == .stage ? Palette.muted : Palette.dim

    if kind == nil {
      Circle().fill(color).frame(width: 4, height: 4)
    } else {
      Capsule().fill(color).frame(width: current ? 12 : kind == .stage ? 10 : 8, height: 2)
    }
  }
}
