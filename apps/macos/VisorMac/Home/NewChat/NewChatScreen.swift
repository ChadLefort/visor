import SwiftUI
import VisorKit

struct NewChatScreen: View {
  let path: String?
  @Environment(AppModel.self) private var app

  var body: some View {
    let project = path.map { app.project(at: $0) ?? Project(path: $0) }
    let projects = app.dashboard?.projects ?? []

    NewChatPage(project: project, draft: DraftStore.shared.newChat(in: path, on: app.client?.server.origin))
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
      .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
      .pageTitle(
        project?.name ?? "New chat", subtitle: project == nil ? nil : "New chat",
        menu: project.flatMap { projects.count > 1 ? ProjectSwitch(path: $0.path, projects: projects) : nil }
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
