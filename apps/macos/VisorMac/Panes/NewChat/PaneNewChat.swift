import SwiftUI
import VisorKit

struct PaneNewChat: View {
  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app

  var body: some View {
    NewChatPage()
      .task(id: focused) {
        guard focused, let request = model.composing else { return }

        model.composing = nil
        await Task.yield()
        app.compose = request
      }
  }
}
