import SwiftUI
import VisorKit

struct ProjectNewChat: View {
  let path: String
  @Environment(AppModel.self) private var app

  var body: some View {
    let project = app.project(at: path) ?? Project(path: path)
    let projects = app.dashboard?.projects ?? []

    NewChatPage(project: project)
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
      .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
      .pageTitle(
        project.name, subtitle: "New chat",
        menu: projects.count > 1 ? ProjectSwitch(path: path, projects: projects) : nil
      )
  }
}

private struct ProjectSwitch: View {
  @Environment(AppModel.self) private var app
  let path: String
  let projects: [Project]

  var body: some View {
    Picker(
      "Project",
      selection: Binding {
        path
      } set: { next in
        app.newChat(NewChatRequest(directory: app.project(at: next)))
      }
    ) {
      ForEach(projects) { Text($0.name).tag($0.path) }
    }
    .pickerStyle(.inline)
    .labelsHidden()
  }
}
