import SwiftUI
import VisorKit

/// A file in the web app's editor, under the app's own bar: Find file and Search there, and Comment,
/// Explain, Fix and Definition floating over the code while something is selected.
struct EditorScreen: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  let path: String
  @State private var editor = EditorBridge()

  var body: some View {
    Group {
      if let client = app.client, let url = url(client) {
        EditorWebView(url: url, client: client, editor: editor).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .background(Palette.bg)
    .overlay {
      if let problem = editor.problem {
        ContentUnavailableView(
          "Can't open the editor", systemImage: "exclamationmark.triangle",
          description: Text("\(problem) Plain view, under Actions, shows the file without it."))
      }
    }
    #if DEBUG
      .overlay(alignment: .topLeading) {
        // Tours wait on this: the page said it's hosted and runs commands.
        Text(editor.logs.joined(separator: " | ")).font(.system(size: 1)).opacity(0.01).accessibilityIdentifier(
          "editor-log")

        if editor.ready { Text("ready").font(.system(size: 1)).opacity(0.01).accessibilityIdentifier("editor-ready") }
      }
    #endif
    .overlay(alignment: .bottom) {
      if editor.selected {
        HStack(spacing: 4) {
          ForEach([EditorBridge.Command.comment, .explain, .fix, .definition], id: \.self) { command in
            Button {
              editor.run(command)
            } label: {
              VStack(spacing: 3) {
                Image(systemName: command.symbol).font(.system(size: 17, weight: .medium))
                Text(command.title).font(.caption2.weight(.medium))
              }
              .foregroundStyle(Palette.text)
              .frame(width: 72, height: 50)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .glassEffect(Palette.glass.interactive(), in: .capsule)
        .padding(.bottom, 52)
        .transition(.move(edge: .bottom).combined(with: .opacity))
        .sensoryFeedback(.selection, trigger: editor.selected)
      }
    }
    .animation(.snappy, value: editor.selected)
    .navigationTitle((path as NSString).lastPathComponent)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        Button(EditorBridge.Command.findFiles.title, systemImage: EditorBridge.Command.findFiles.symbol) {
          editor.run(.findFiles)
        }
        Button(EditorBridge.Command.search.title, systemImage: EditorBridge.Command.search.symbol) {
          editor.run(.search)
        }
        // The same actions on the cursor's line when nothing is selected.
        Menu("Actions", systemImage: "sparkles") {
          ForEach([EditorBridge.Command.comment, .explain, .fix, .definition, .save], id: \.self) { command in
            Button(command.title, systemImage: command.symbol) { editor.run(command) }
          }

          Divider()

          // The app's own plain view, for a Visor whose editor can't be hosted yet.
          NavigationLink(value: Route.file(folder, path)) {
            Label("Plain view", systemImage: "doc.plaintext")
          }
        }
      }
    }
  }

  private func url(_ client: VisorClient) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/code"
    parts?.queryItems = [.init(name: "folder", value: folder.path), .init(name: "file", value: path)]

    return parts?.url
  }
}
