import SwiftUI
import VisorKit

struct PersonaView: View {
  @Environment(AppModel.self) private var app
  @State private var files = Resource<MemoryFiles>()
  @State private var opened: MemoryFiles.File?

  var body: some View {
    SettingsList {
      Section {
        if let read = files.value {
          ForEach(MemoryFiles.File.allCases) { file in
            Button {
              opened = file
            } label: {
              row(file, files: read).contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        } else if files.loading {
          GhostRows(label: "Loading the persona", count: MemoryFiles.File.allCases.count)
        }
      } header: {
        Text("Persona")
      } footer: {
        Text("What chats without a project read about Visor and you. Project and ticket work never sees these.")
      }
    }
    .overlay { ResourceStatus(resource: files, failure: "Couldn't load", ghosted: true) }
    .ringRefreshable { await files.load(app.client) { try await $0.memory() } }
    .navigationDestination(item: $opened) { file in
      PersonaFileEditor(file: file, files: files, text: files.value?.text(file) ?? "")
    }
    .task { await files.load(app.client) { try await $0.memory() } }
  }

  private func row(_ file: MemoryFiles.File, files: MemoryFiles) -> some View {
    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        Text(file.title).foregroundStyle(Palette.text)
        Text(preview(files.text(file))).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: Space.xl)

      Text(file.fileName).font(.mono(12)).foregroundStyle(Palette.dim)
      Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
    }
  }

  private func preview(_ text: String) -> String {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    return trimmed.isEmpty ? "Empty" : trimmed
  }
}
