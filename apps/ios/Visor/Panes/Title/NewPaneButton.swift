import SwiftUI

struct NewPaneButton: View {
  @Environment(AppModel.self) private var app
  var routes: [Route] = []

  var body: some View {
    if app.panes.canAdd {
      Section {
        Button("New pane", systemImage: "rectangle.split.1x2") { app.newPane(routes) }
          .accessibilityIdentifier("new-pane")
      }
    }
  }
}
