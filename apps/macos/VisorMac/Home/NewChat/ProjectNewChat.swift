import SwiftUI
import VisorKit

struct ProjectNewChat: View {
  let path: String
  @Environment(AppModel.self) private var app
  @Environment(\.vimCovered) private var covered
  @State private var composer = HomeSizes.restingComposer

  var body: some View {
    let project = app.project(at: path) ?? Project(path: path)
    let projects = app.dashboard?.projects ?? []

    GeometryReader { pane in
      let width = HomeGridLayout.width(in: pane.size.width)
      let sizes = HomeSizes([], in: pane.size, width: width, composer: composer, summary: 2)

      VStack(spacing: 0) {
        ScrollView {
          greeting(project, sizes: sizes)
            .homePage(width: width, height: pane.size.height - composer - HomeSizes.foot)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollEdgeFades()

        HomeComposer(height: $composer, project: project)
      }
    }
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
    .pageTitle(
      project.name, subtitle: "New chat", menu: projects.count > 1 ? ProjectSwitch(path: path, projects: projects) : nil
    )
  }

  private func greeting(_ project: Project, sizes: HomeSizes) -> some View {
    HomeGreeting(gaps: sizes.greeting) {
      HomeEye(eye: app.homeEye, covered: covered, size: sizes.eye, lift: sizes.lift, words: sizes.words)
    } summary: {
      Text("What are we working on in \(project.name)?")
        .font(HomeSizes.summary)
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)

      HStack(spacing: Space.xs) {
        ProjectIcon(project: project, size: 16)

        Text(project.path).font(.mono(13)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
      .help(project.path)
      .accessibilityElement(children: .combine)
    }
    .zIndex(app.start.flying ? 1 : 0)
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
