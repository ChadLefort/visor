import SwiftUI
import VisorKit

/// What a conversation changed, in the web app's diff with its syntax colours, under the app's own
/// bar: the changed files' tree under Files, Comments, and the comparison under More. Lines picked on
/// the diff and its comments open in the app's own sheets.
struct DiffScreen: View {
  @Environment(ConversationModel.self) private var model
  @State private var diff: EditorBridge
  @State private var picking = false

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
    .navigationSubtitle(diff.changes.map { "\($0.files.count) changed" } ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .sheet(isPresented: $picking) {
      if let changes = diff.changes {
        ChangedFilesSheet(files: changes.files, current: changes.active, pick: diff.showFile)
      }
    }
    .toolbar(.hidden, for: .tabBar)
    .commentSheets(diff)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if diff.ready {
          if diff.changes?.files.isEmpty == false {
            Button("Files", systemImage: "list.bullet.indent") { picking = true }
          }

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
