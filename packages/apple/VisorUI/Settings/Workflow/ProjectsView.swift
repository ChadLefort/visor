import SwiftUI
import VisorKit

struct ProjectsView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    SettingsList {
      ForEach(app.dashboard?.projects ?? []) { project in
        NavigationLink(value: Route.directory(CodeDirectory(path: project.path, name: project.name, detail: "Project")))
        {
          HStack(spacing: 12) {
            ProjectIcon(project: project, size: 22).frame(width: 28, height: 28)

            VStack(alignment: .leading, spacing: 2) {
              Text(project.name).font(.mono(15))
              Text(project.path).font(.footnote).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      RefusedProjects()
    }
    .pageTitle("Projects")
  }
}
