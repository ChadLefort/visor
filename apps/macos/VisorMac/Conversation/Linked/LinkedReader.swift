import SwiftUI
import VisorKit

struct LinkedReader<Content: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let external: TicketLinks?
  @ViewBuilder let content: (LinkedItems?) -> Content
  @State private var board = JiraBoardModel()

  var body: some View {
    let items = model.ticket.map {
      LinkedItems(
        app: app, model: model, ticket: $0, external: external, planning: planned?.value, board: board,
        openURL: openURL)
    }

    content(items)
      .task(id: model.ticket?.updatedAt) { await planned?.load() }
      .task(id: items?.reads) { await items?.load() }
  }

  private var planned: Cached<LinkedPlanning>? {
    guard let ticket = model.ticket, let client = model.client else { return nil }

    return app.queries(for: client)[ChatsService.planning(ticket.key)]
  }
}
