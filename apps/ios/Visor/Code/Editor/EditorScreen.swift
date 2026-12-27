import SwiftUI
import VisorKit

struct EditorScreen: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory
  let path: String
  var line: Int?
  @State private var editor: EditorBridge
  @State private var finderKind: CodeFinderState.PickerKind?
  @State private var jumpedToInitialLine = false

  init(directory: CodeDirectory, path: String, line: Int? = nil) {
    self.directory = directory
    self.path = path
    self.line = line
    _editor = State(initialValue: EditorBridge(directory: directory.path, menu: [.comment, .explain, .fix]))
  }

  var body: some View {
    Group {
      if let client = app.client, let url = url(client) {
        EditorPage(url: url, client: client, editor: editor).ignoresSafeArea(edges: .bottom)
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
    .bridgeProbes(editor)
    .overlay(alignment: .bottom) {
      // A Visor without the phone host runs none of these, so they wait for it.
      if editor.selected && editor.ready {
        HStack(spacing: 4) {
          ForEach([EditorCommand.comment, .explain, .fix, .definition], id: \.self) { command in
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
        .controlGlass(in: .capsule)
        .padding(.bottom, 52)
        .transition(.move(edge: .bottom).combined(with: .opacity))
        .sensoryFeedback(.selection, trigger: editor.selected)
      }
    }
    .animation(.snappy, value: editor.selected)
    .pageTitle(title, menu: editor.ready && !editor.tabs.isEmpty ? OpenFilesMenu(editor: editor) : nil)
    .navigationBarTitleDisplayMode(.inline)
    .comesBack(on: editor.active.map { .editor(directory, $0) }, openedWith: .editor(directory, path, line: line))
    .commentSheets(editor)
    .sheet(item: $finderKind) { kind in
      PhoneCodeFinderSheet(initialKind: kind, directory: directory) { _, pickedPath, pickedLine in
        Task { _ = await editor.opens(pickedPath, line: pickedLine) }
      }
    }
    .onChange(of: editor.ready) { _, ready in
      guard ready, let line, line > 0, !jumpedToInitialLine else { return }

      jumpedToInitialLine = true
      Task { _ = await editor.opens(path, line: line) }
    }
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if editor.ready {
          Button("Comments", systemImage: "text.bubble") { editor.listing = true }
            .badge(editor.threads.open)
        }

        Menu("More", systemImage: "ellipsis") {
          NewPaneButton()

          Button("Find file", systemImage: "doc.text.magnifyingglass") { finderKind = .files }
          Button("Search code", systemImage: "magnifyingglass") { finderKind = .grep }

          if editor.ready {
            Divider()

            ForEach([EditorCommand.comment, .explain, .fix, .definition, .save], id: \.self) { command in
              Button(command.title, systemImage: command.symbol) { editor.run(command) }
            }

            Divider()
          }

          NavigationLink(value: Route.file(directory, path)) {
            Label("Plain view", systemImage: "doc.plaintext")
          }
        }
      }
    }
  }

  private var title: String { ((editor.active ?? path) as NSString).lastPathComponent }

  // `phone` has the page leave out what the app's bar replaces from its first paint.
  private func url(_ client: VisorClient) -> URL? {
    client.codePage([
      .init(name: "folder", value: directory.path), .init(name: "file", value: path),
      .init(name: "phone", value: "true"),
    ])
  }
}

private struct OpenFilesMenu: View {
  let editor: EditorBridge

  var body: some View {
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
  }

  @ViewBuilder
  private func tabLabel(_ tab: EditorTabsReport.Tab, closing: Bool = false) -> some View {
    Text(closing ? "Close \(tab.name)" : tab.name)

    if let directory = tab.folder { Text(directory) }
  }
}
