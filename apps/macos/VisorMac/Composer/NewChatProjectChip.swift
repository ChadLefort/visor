import SwiftUI
import VisorKit

struct NewChatProjectChip: View {
  @Environment(AppModel.self) private var app
  @Binding var directory: Project?
  @Binding var choosing: Bool
  let projects: [Project]
  @State private var keyed: String?

  var body: some View {
    let shown = app.project(at: directory?.path)

    Button {
      choosing = true
    } label: {
      HStack(spacing: 5) {
        if let shown {
          ProjectIcon(project: shown, size: 13)
        } else {
          Image(systemName: "folder").font(ChatFont.caption)
        }
        Text(shown?.name ?? "No directory").font(ChatFont.chip).lineLimit(1)
        ChipChevron()
      }
      .foregroundStyle(directory != nil ? Palette.accent : Palette.muted)
      .chip(open: choosing)
    }
    .buttonStyle(.plain)
    .fixedSize()
    .help("The project the chat works in")
    .chipPopover(isPresented: $choosing) {
      PopoverPanel {
        PopoverHeading("Project")
        row(nil)

        if !projects.isEmpty { PopoverSeparator() }

        ForEach(projects) { row($0) }
      }
      .popoverKeys([""] + projects.map(\.path), highlighted: $keyed) { path in
        pick(projects.first { $0.path == path })
      }
      .onAppear { keyed = directory?.path ?? "" }
    }
  }

  private func row(_ project: Project?) -> some View {
    PopoverRow(
      project?.name ?? "No directory", selected: project?.path == directory?.path,
      highlighted: keyed == project?.path ?? ""
    ) {
      pick(project)
    } lead: {
      if let project {
        ProjectIcon(project: project, size: 16)
      } else {
        Image(systemName: "bubble.left").foregroundStyle(Palette.muted)
      }
    }
  }

  private func pick(_ project: Project?) {
    directory = project
    choosing = false
  }
}
