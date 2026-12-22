import SwiftUI
import VisorKit

struct StartChatButton: View {
  @Environment(AppModel.self) private var app
  let start: (NewChatRequest) -> Void
  @State private var picking = false

  var body: some View {
    Button("Do with an agent", systemImage: "plus.bubble") { picking = true }
      .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) {
        StartChatPicker(projects: app.dashboard?.projects ?? []) { project in
          picking = false
          start(NewChatRequest(directory: project, general: project == nil))
        }
      }
  }
}

private struct StartChatPicker: View {
  let projects: [Project]
  let pick: (Project?) -> Void
  @State private var query = ""
  @State private var keyed: String?

  private static let general = "general"

  var body: some View {
    let found = projects.filter { matches("\($0.name) \($0.path)") }
    let offersGeneral = matches("Chat General chat")
    let rows = (offersGeneral ? [Self.general] : []) + found.map(\.path)

    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Search projects", text: $query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = rows.first { choose(first) }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("Start a chat in")

        if offersGeneral {
          PopoverRow("Chat", detail: "General chat", highlighted: keyed == Self.general) {
            choose(Self.general)
          } lead: {
            Image(systemName: "bubble.left").font(.system(size: 14)).foregroundStyle(Palette.muted)
          }
        }

        ForEach(found) { project in
          PopoverRow(project.name, detail: project.path, highlighted: keyed == project.path) {
            choose(project.path)
          } lead: {
            ProjectIcon(project: project)
          }
        }

        if rows.isEmpty { PopoverNote("No project matches.") }
      }
    }
    .popoverKeys(rows, highlighted: $keyed, choose: choose)
  }

  private func matches(_ text: String) -> Bool { query.isEmpty || text.localizedStandardContains(query) }

  private func choose(_ id: String) { pick(projects.first { $0.path == id }) }
}
