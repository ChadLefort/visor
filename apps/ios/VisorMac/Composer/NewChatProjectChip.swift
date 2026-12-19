import SwiftUI
import VisorKit

struct NewChatProjectChip: View {
  @Binding var directory: Project?
  @Binding var choosing: Bool
  let projects: [Project]
  @State private var keyed: String?

  var body: some View {
    Button {
      choosing = true
    } label: {
      HStack(spacing: 5) {
        Image(systemName: "folder").font(ChatFont.caption)
        Text(directory?.name ?? "No directory").font(ChatFont.chip).lineLimit(1)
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
      project?.name ?? "No directory", selected: project == directory, highlighted: keyed == project?.path ?? ""
    ) {
      pick(project)
    } lead: {
      Image(systemName: project == nil ? "bubble.left" : "folder").foregroundStyle(Palette.muted)
    }
  }

  private func pick(_ project: Project?) {
    directory = project
    choosing = false
  }
}
