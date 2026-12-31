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
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.openURL) private var openURL
  let external: TicketLinks?
  let subtitle: String?
  let todos: [ConversationTodo]
  var height: CGFloat = 28
  let open: Bool
  let toggle: () -> Void
  @State private var board = JiraBoardModel()
  @State private var sheet: LinkedSheet?

  var body: some View {
    let items = model.ticket.map {
      LinkedItems(
        app: app, model: model, ticket: $0, external: external, planning: planned?.value, board: board,
        openURL: openURL)
    }

    row(items)
      .environment(\.barControlHeight, height)
      .task(id: model.ticket?.updatedAt) { await planned?.load() }
      .task(id: items?.reads) { await items?.load() }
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

  private var planned: Cached<LinkedPlanning>? {
    guard let ticket = model.ticket, ticket.isChat, let client = model.client else { return nil }

    return app.queries(for: client)[ChatsService.planning(ticket.key)]
  }
}
