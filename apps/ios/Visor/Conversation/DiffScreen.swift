import SwiftUI
import VisorKit

/// What a conversation changed, in the web app's diff with its syntax colours, under the app's own
/// bar: the changed files in the title's menu, Comments, and the comparison under More. Lines picked
/// on the diff and its comments open in the app's own sheets.
struct DiffScreen: View {
  @Environment(ConversationModel.self) private var model
  @State private var diff: EditorBridge

  init(folder: String) {
    _diff = State(initialValue: EditorBridge(folder: folder, menu: []))
  }

  var body: some View {
    Group {
      if let client = model.client, let url = url(client) {
        EditorWebView(url: url, client: client, editor: diff).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .screenBackground()
    .overlay {
      if let problem = diff.problem {
        ContentUnavailableView(
          "Can't show the changes", systemImage: "exclamationmark.triangle", description: Text(problem))
      }
    }
    .bridgeProbes(diff)
    .navigationTitle("Changes")
    .navigationBarTitleDisplayMode(.inline)
    .toolbarTitleMenu {
      if diff.ready, let changes = diff.changes, !changes.files.isEmpty {
        ChangedFilesMenu(diff: diff, changes: changes)
      }
    }
    .toolbar(.hidden, for: .tabBar)
    .commentSheets(diff)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if diff.ready {
          Button("Comments", systemImage: "text.bubble") { diff.listing = true }
            .badge(diff.threads.open)

          Menu("More", systemImage: "ellipsis") {
            if let changes = diff.changes {
              Picker("Compare", selection: Binding(get: { changes.scope }, set: { diff.compare($0) })) {
                ForEach(changes.scopes) { Text($0.label).tag($0.id) }
              }
              .pickerStyle(.inline)
            }

            Button("Refresh", systemImage: "arrow.clockwise") { Task { await diff.refresh() } }
          }
        }
      }
    }
  }

  private func url(_ client: VisorClient) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/changes/\(model.key)"
    // `phone` has the page leave out what the app's bar replaces from its first paint.
    parts?.queryItems = [.init(name: "phone", value: "true")]

    return parts?.url
  }
}

/// The changed files, in the title's menu in place of the page's file tree: the one picked last is
/// checked, and a pick shows another.
private struct ChangedFilesMenu: View {
  let diff: EditorBridge
  let changes: DiffChangesReport

  var body: some View {
    Picker("Changed files", selection: Binding(get: { changes.active }, set: { $0.map(diff.showFile) })) {
      ForEach(changes.files) { file in
        VStack {
          Text(file.name)
          Text(detail(file))
        }
        .tag(Optional(file.path))
      }
    }
    .pickerStyle(.inline)
  }

  // Its folder, or where it was when it moved, and how many lines came and went.
  private func detail(_ file: DiffChangesReport.File) -> String {
    [file.from.map { "from \($0)" } ?? file.folder, "+\(file.added) -\(file.removed)"].compactMap { $0 }
      .joined(separator: " · ")
  }
}
