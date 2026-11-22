import SwiftUI
import VisorKit

/// A file in the web app's editor, under the app's own bar: Find file, Search and Comments there, and
/// Comment, Explain, Fix and Definition floating over the code while something is selected. Comments
/// open in the app's own sheets.
struct EditorScreen: View {
  @Environment(AppModel.self) private var app
  let folder: CodeFolder
  let path: String
  @State private var editor: EditorBridge

  init(folder: CodeFolder, path: String) {
    self.folder = folder
    self.path = path
    _editor = State(initialValue: EditorBridge(folder: folder.path))
  }

  var body: some View {
    Group {
      if let client = app.client, let url = url(client) {
        EditorWebView(url: url, client: client, editor: editor).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .screenBackground()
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

        // Each thread's messages and whether it's open, like "threads 2-open".
        Text(
          "threads "
            + editor.threads.map { "\($0.count)-\($0.isResolved ? "resolved" : "open")" }.joined(separator: ",")
        )
        .font(.system(size: 1)).opacity(0.01).accessibilityIdentifier("editor-threads")
      }
    #endif
    .overlay(alignment: .bottom) {
      // A Visor without the phone host runs none of these, so they wait for it.
      if editor.selected && editor.ready {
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
    .navigationTitle(title)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar(.hidden, for: .tabBar)
    .sheet(item: $editor.composing) { CommentComposer(request: $0, editor: editor).failureAlert() }
    .sheet(item: Binding(get: { editor.reading.map(Reading.init) }, set: { editor.reading = $0?.id })) {
      CommentThreadSheet(id: $0.id, editor: editor).failureAlert()
    }
    .sheet(isPresented: $editor.listing) { CommentList(editor: editor).failureAlert() }
    .toolbar {
      if editor.ready && !editor.tabs.isEmpty {
        ToolbarItem(placement: .principal) { OpenFilesMenu(title: title, editor: editor) }
      }

      ToolbarItemGroup(placement: .topBarTrailing) {
        if editor.ready {
          Button(EditorBridge.Command.findFiles.title, systemImage: EditorBridge.Command.findFiles.symbol) {
            editor.run(.findFiles)
          }
          Button(EditorBridge.Command.search.title, systemImage: EditorBridge.Command.search.symbol) {
            editor.run(.search)
          }
          Button("Comments", systemImage: "text.bubble") { editor.listing = true }
            .badge(editor.threads.open)
        }
        // The same actions on the cursor's line when nothing is selected.
        Menu("Actions", systemImage: "sparkles") {
          if editor.ready {
            ForEach([EditorBridge.Command.comment, .explain, .fix, .definition, .save], id: \.self) { command in
              Button(command.title, systemImage: command.symbol) { editor.run(command) }
            }

            Divider()
          }

          // The app's own plain view, for a Visor whose editor can't be hosted yet.
          NavigationLink(value: Route.file(folder, path)) {
            Label("Plain view", systemImage: "doc.plaintext")
          }
        }
      }
    }
  }

  // The file showing, which switching in the page or the title's menu changes.
  private var title: String { ((editor.active ?? path) as NSString).lastPathComponent }

  private func url(_ client: VisorClient) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    parts?.path = "/code"
    // `phone` has the page leave out what the app's bar replaces from its first paint.
    parts?.queryItems = [
      .init(name: "folder", value: folder.path), .init(name: "file", value: path), .init(name: "phone", value: "true"),
    ]

    return parts?.url
  }
}

/// The title, as a menu of the open files in place of the page's tab row: the one showing is checked,
/// a pick shows another, and Close closes one or the rest.
private struct OpenFilesMenu: View {
  let title: String
  let editor: EditorBridge

  var body: some View {
    Menu {
      Picker("Open files", selection: Binding(get: { editor.active }, set: { $0.map(editor.openTab) })) {
        ForEach(editor.tabs) { tab in
          VStack { tabLabel(tab) }.tag(Optional(tab.path))
        }
      }
      .pickerStyle(.inline)

      Section {
        Menu("Close", systemImage: "xmark") {
          ForEach(editor.tabs) { tab in
            Button {
              editor.closeTab(tab.path)
            } label: {
              tabLabel(tab, closing: true)
            }
          }
        }

        if let active = editor.active, editor.tabs.count > 1, editor.tabs.contains(where: { $0.path == active }) {
          Button("Close others", systemImage: "xmark.square") { editor.closeOtherTabs(active) }
        }
      }
    } label: {
      HStack(spacing: 4) {
        // As the bar's own titles are set (`Fonts.styleTitles`).
        Text(title).font(.custom(Fonts.mono, size: 17, relativeTo: .headline).weight(.semibold)).lineLimit(1)
          .truncationMode(.middle)
        Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
      }
      .foregroundStyle(Palette.text)
      .padding(.leading, 8)
    }
    .accessibilityLabel("Open files, showing \(title)")
    .accessibilityIdentifier("open-files")
  }

  // Its folder under its name, when another open file has the same name, as the web's tab has it.
  @ViewBuilder
  private func tabLabel(_ tab: EditorTabsReport.Tab, closing: Bool = false) -> some View {
    Text(closing ? "Close \(tab.name)" : tab.name)

    if let folder = tab.folder { Text(folder) }
  }
}

/// A thread to show in a sheet, by its id.
private struct Reading: Identifiable {
  let id: String
}
