import SwiftUI
import VisorKit

struct RefusedProjects: View {
  @Environment(AppModel.self) private var app
  @State private var removing: ProjectRemoval?

  var body: some View {
    if let refused = app.dashboard?.refusedProjects, !refused.isEmpty {
      Section {
        ForEach(refused) { project in
          HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
              Text(project.name).foregroundStyle(Palette.text)
              Text(project.reason).font(.footnote).foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            }

            Spacer(minLength: 0)

            Button("Remove…") {
              Task { removing = await app.removal(of: project.path, named: project.name) }
            }
            #if os(macOS)
              .buttonStyle(BoardButtonStyle())
            #else
              .buttonStyle(.borderless)
            #endif
            .accessibilityLabel("Remove \(project.name)")
          }
          .listRowBackground(Palette.panel)
        }
      } header: {
        Text("Not used")
      } footer: {
        Text("Visor keeps tasks out of these directories.")
      }
      .asksBeforeRemoving($removing)
    }
  }
}
