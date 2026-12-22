import SwiftUI
import VisorKit

struct NoChats: View {
  @Environment(AppModel.self) private var app
  let inWork: Int

  var body: some View {
    MascotEmptyState(
      title: "No chats yet", message: "Ask anything. Pick a project to keep it in Work.",
      primary: .init(label: "New chat", symbol: "square.and.pencil") { app.compose = NewChatRequest() },
      link: inWork > 0
        ? .init(label: inWork == 1 ? "1 chat in Work" : "\(inWork) chats in Work") { app.show(Place.work.path) } : nil)
  }
}
