import SwiftUI
import VisorKit

struct ConversationFocusRow<Title: View>: View {
  let external: TicketLinks?
  let open: Bool
  let toggle: () -> Void
  @ViewBuilder let title: () -> Title

  var body: some View {
    HStack(spacing: Space.xs) {
      title().frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)

      ConversationLinks(external: external, subtitle: nil, todos: [], open: open, toggle: toggle).fixedSize()
    }
    .readingColumn()
    .padding(.vertical, Space.sm)
  }
}

struct ConversationLinks: View {
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  let external: TicketLinks?
  let subtitle: String?
  let todos: [ConversationTodo]
  var height: CGFloat = 28
  let open: Bool
  let toggle: () -> Void
  @State private var sheet: LinkedSheet?

  var body: some View {
    LinkedReader(external: external) { row($0) }.environment(\.barControlHeight, height)
  }

  // oxlint-disable-next-line visor/comments -- a stack asks for its content's least width, where a ViewThatFits fits no choice and builds them all; an overlay asks the real width
  @ViewBuilder private func row(_ items: LinkedItems?) -> some View {
    if keyboard.focusing {
      controls(items, named: true)
    } else {
      Color.clear
        .frame(height: height)
        .overlay(alignment: .leading) {
          if let items, items.count > 0 {
            ViewThatFits(in: .horizontal) {
              controls(items, named: true)
              controls(items, named: false)
              ScrollView(.horizontal) { controls(items, named: false) }
                .scrollIndicators(.hidden)
                .scrollEdgeFades(.horizontal)
            }
          } else {
            controls(items, named: true)
          }
        }
    }
  }

  private func controls(_ items: LinkedItems?, named: Bool) -> some View {
    HStack(spacing: Space.xs) {
      ProgressButton(ticket: model.ticket, todos: todos, named: named, open: open, toggle: toggle)

      if let items, items.count > 0 {
        LinkedPill(items: items, sheet: $sheet)
      } else if let subtitle {
        Text(subtitle).font(.desk(.caption)).foregroundStyle(Palette.dim).lineLimit(1)
      }

      if model.instance == nil { ConnectedTabBadge(conversation: model.key) }
    }
  }
}
