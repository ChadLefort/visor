import SwiftUI
import VisorKit

struct PaneNewChat: View {
  private static let mark = 72.0

  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app

  var body: some View {
    VStack(spacing: Space.xl) {
      MascotMark(look: app.homeEye.look).frame(width: Self.mark)

      NewChatComposer(docked: true)
    }
    .padding(Space.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    // oxlint-disable-next-line visor/comments -- NewChatComposer takes the keys when AppModel.compose is set
    // The composer takes the keys, and a project, from the app's request, which only the focused pane's one answers.
    .task(id: focused) {
      guard focused, let request = model.composing else { return }

      model.composing = nil
      await Task.yield()
      app.compose = request
    }
  }
}
