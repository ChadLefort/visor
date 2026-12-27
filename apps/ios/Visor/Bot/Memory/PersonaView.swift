import SwiftUI
import VisorKit

struct PersonaView: View {
  @Environment(AppModel.self) private var app
  @State private var files = Resource<MemoryFiles>()

  var body: some View {
    SettingsList {
      Section {
        // Only once read, so an editor never opens on a file it hasn't seen and saves it empty.
        if let read = files.value {
          ForEach(MemoryFiles.File.allCases) { file in
            NavigationLink {
              MemoryFileEditor(file: file, files: files, text: read.text(file)).ignoresOtherPanesKeyboard()
            } label: {
              row(file, files: read)
            }
          }
        } else if files.loading {
          GhostRows(label: "Loading the persona", count: MemoryFiles.File.allCases.count)
        }
      } footer: {
        Text("Project and ticket work never sees these.")
      }
      .listRowBackground(Palette.panel)
    }
    .paneTitle("Persona")
    .overlay { ResourceStatus(resource: files, failure: "Couldn't load", ghosted: true) }
    .task { await load() }
    .ringRefreshable { await load() }
  }

  private func row(_ file: MemoryFiles.File, files: MemoryFiles) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      HStack {
        Text(file.title)
        Spacer()
        Text(file.fileName).font(.mono(12)).foregroundStyle(Palette.dim)
      }

      Text(preview(files.text(file))).font(.footnote).foregroundStyle(Palette.muted).lineLimit(2)
    }
  }

  private func preview(_ text: String) -> String {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    return trimmed.isEmpty ? "Empty" : trimmed
  }

  private func load() async {
    await files.load(app.client) { try await $0.memory() }
  }
}
