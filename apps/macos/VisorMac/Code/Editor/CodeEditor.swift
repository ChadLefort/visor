import AppKit
import SwiftUI
import VisorKit
import WebKit

struct CodeView: View {
  var body: some View { CodeEditor(directory: nil, file: nil, pushed: false) }
}

struct DirectoryView: View {
  let directory: CodeDirectory

  var body: some View { CodeEditor(directory: directory, file: nil, pushed: true) }
}

struct EditorScreen: View {
  let directory: CodeDirectory
  let path: String
  let line: Int?

  var body: some View { CodeEditor(directory: directory, file: path, line: line, pushed: true) }
}

private struct CodeEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  let directory: CodeDirectory?
  let file: String?
  var line: Int?
  let pushed: Bool
  @State private var attempt = 0
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paneModel) private var pane
  @Environment(\.paneWidth) private var paneWidth
  @State private var editorProblem: String?
  @State private var paneTreeOpen = true

  private var session: CodeSession { CodeSession.of(pane?.id ?? paneStore.docked.id) }

  var body: some View {
    let editor = session.editor
    let usesWindowSidebar = paneStore.ownsSidebar(pane)
    let showsInlineSidebar = !usesWindowSidebar && !pushed && paneTreeOpen

    HStack(spacing: 0) {
      if showsInlineSidebar {
        CodeSidebar(session: session, area: pane.map { .pane($0.id) } ?? .sidebar).inlineSidebar(in: paneWidth)
      }

      VStack(spacing: 0) {
        if editor.ready, !pushed, !(editor.tabsReported && editor.tabs.isEmpty) { EditorHeader(session: session) }

        editorBody(editor)
      }
    }
    .animation(DeskMotion.enter, value: editor.ready)
    .editorFrame(docked: pane == nil)
    .codeGit(session, client: app.client, sidebar: showsInlineSidebar ? PaneLook.sidebarWidth(in: paneWidth) : 0)
    .overlay {
      if let problem = editor.problem {
        ContentUnavailableView {
          Label("Can't open the editor", systemImage: "exclamationmark.triangle")
        } description: {
          Text(problem)
        } actions: {
          Button("Try again") {
            CodeLog.reload("user retry")
            editor.problem = nil
            session.resetWebView()
            attempt += 1
          }
        }
        .background(Palette.bg)
      }
    }
    .overlay(alignment: .bottom) {
      if editor.selected && editor.ready { SelectionBar(editor: editor) }
    }
    .animation(DeskMotion.enter, value: editor.selected)
    .commentSheets(editor)
    .onChange(of: ObjectIdentifier(editor), initial: true) { editor.reveal = showInTree }
    .pageTitle(title, subtitle: subtitle)
    .paneValue(\.pageHistory, pushed ? nil : fileHistory(editor))
    .pageTools {
      if !pushed {
        if !usesWindowSidebar { treeToggle }
        if editor.ready { tools(editor) }
        if session.git != nil { gitTool }
      }
    }
    .alert(
      "Couldn't open the editor",
      isPresented: Binding(get: { editorProblem != nil }, set: { if !$0 { editorProblem = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(editorProblem ?? "")
    }
    .task(id: app.client?.server.origin) {
      await session.show(directory, file: file, line: line, client: app.client)
      if pushed { dismiss() }
    }
  }

  private func fileHistory(_ editor: EditorBridge) -> PageHistory {
    PageHistory(
      canGoBack: editor.history?.back == true, canGoForward: editor.history?.forward == true,
      back: { editor.run(.fileBack) }, forward: { editor.run(.fileForward) },
      web: editor.ready ? session.shownWebView : nil,
      scrolls: { await editor.scrollsSideways(at: $1, towardsStart: $0 == .back) })
  }

  private func editorBody(_ editor: EditorBridge) -> some View {
    let bodyBranch: String =
      if pushed {
        "pushed"
      } else if let client = app.client, let shown = session.directory,
        CodeSession.page(client, directory: shown.path, file: session.opening) != nil
      {
        "editorPage"
      } else if app.client == nil {
        "disconnected"
      } else if session.directories.value?.isEmpty == true {
        "noDirectories"
      } else if session.directories.loading {
        "loadingDirectories"
      } else {
        "directoryStatus"
      }
    let answered = editor.ready || editor.tabsReported || editor.problem != nil
    let waits = bodyBranch == "loadingDirectories" || bodyBranch == "editorPage" && !answered

    return Group {
      if pushed {
        Color.clear
      } else if let client = app.client, let shown = session.directory,
        let url = CodeSession.page(client, directory: shown.path, file: session.opening)
      {
        editorPage(editor, url: url, client: client, directory: shown)
      } else if app.client == nil {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      } else if session.directories.value?.isEmpty == true {
        ContentUnavailableView(
          "No directories", systemImage: "folder", description: Text("Add a project in Visor to see its files here."))
      } else {
        ResourceStatus(resource: session.directories, failure: "Can't read the directories", ghosted: true)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .overlay { if waits { EditorGhost() } }
    .onChange(of: bodyBranch, initial: true) { _, next in
      CodeLog.info(
        "bodyBranch=\(next) pushed=\(pushed) \(session.sessionLabel) pane=\(pane.map { String(describing: $0.id) } ?? "nil") docked=\(paneStore.docked.id) dir=\(session.directory?.name ?? "none")"
      )
    }
  }

  private func editorPage(
    _ editor: EditorBridge, url: URL, client: VisorClient, directory: CodeDirectory
  )
    -> some View
  {
    let alive = editor.ready || editor.tabsReported
    let covered = alive && !editor.dialog
    let unpicked = session.unpicked
    let unreadable =
      covered
      ? editor.unavailable.flatMap { $0.path == editor.active && session.lists($0.path) != false ? $0 : nil } : nil
    let shown = alive && !unpicked && unreadable == nil
    let branch =
      if unpicked {
        "PickFile"
      } else if unreadable != nil {
        "CannotPreview"
      } else if !alive && editor.problem == nil {
        "EditorGhost"
      } else {
        "editor"
      }

    return CodeWebView(session: session, url: url, client: client, editor: editor, leave: leave)
      .id("\(ObjectIdentifier(editor)) \(attempt)")
      .opacity(shown ? 1 : 0)
      .onChange(of: branch, initial: true) { _, next in
        CodeLog.branch(
          next, active: editor.active, pending: session.pending, ready: editor.ready,
          tabsReported: editor.tabsReported, visible: shown)
      }
      .overlay {
        if unpicked {
          PickFile(shortcut: shortcut(.findFiles)) { CodeFinderState.shared.show(.files) }
        } else if let unreadable {
          CannotPreview(
            file: unreadable, opens: ExternalEditor.reaches(directory.path), finder: showsFinder(client, directory)
          ) {
            openInEditor(unreadable.path)
          } reveal: {
            NSWorkspace.shared.activateFileViewerSelecting([
              URL(filePath: directory.path).appending(path: unreadable.path)
            ])
          }
        }
      }
  }

  private func showsFinder(_ client: VisorClient, _ directory: CodeDirectory) -> Bool {
    ExternalEditor.reaches(directory.path) && ExternalEditor.isThisMac(client.server.origin)
      && ExternalEditorPreferences.saved.editor != .system
  }

  private func showInTree(_ path: String) {
    DeskMotion.panel {
      session.show(path)

      if paneStore.ownsSidebar(pane) { Keyboard.shared.show(.all) } else { paneTreeOpen = true }
    }
  }

  private var gitTool: some PageTools {
    PageTool {
      Button {
        session.gitOpen.toggle()
      } label: {
        Label {
          Text("Changes")
        } icon: {
          Image.gitBranch
        }
      }
      .buttonStyle(ToolbarButtonStyle())
      .modifier(CodeGitHint(session: session))
    }
  }

  private var treeToggle: some PageTools {
    PageTool(.leading) {
      Button(paneTreeOpen ? "Hide file tree" : "Show file tree", systemImage: "sidebar.left") {
        DeskMotion.panel { paneTreeOpen.toggle() }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .hint(paneTreeOpen ? "Hide file tree" : "Show file tree")
    }
  }

  private var title: String {
    session.editor.active.map { ($0 as NSString).lastPathComponent } ?? session.directory?.name ?? "Code"
  }

  private var subtitle: String? {
    guard let name = session.directory?.name, let active = session.editor.active else { return nil }

    let folders = (active as NSString).deletingLastPathComponent

    return ([name] + folders.split(separator: "/").map(String.init) + [title]).joined(separator: " › ")
  }

  @PageToolsBuilder private func tools(_ editor: EditorBridge) -> some PageTools {
    PageTool { finderTool(.files, command: .findFiles) }

    PageTool { finderTool(.grep, command: .search) }

    if !editor.threads.isEmpty {
      PageTool {
        Button(editor.threads.open > 0 ? "Comments \(editor.threads.open)" : "Comments", systemImage: "text.bubble") {
          editor.listing = true
        }
        .buttonStyle(ToolbarButtonStyle())
        .help("Comments")
      }
    }

  }

  private func shortcut(_ command: EditorCommand) -> String? {
    let action = KeyMap.action(command == .findFiles ? "app.find-files" : "app.search-code")

    return action.flatMap { KeyBindings(app.dashboard).keys($0).first }.map(KeyAction.label)
  }

  private func finderTool(_ kind: CodeFinderState.PickerKind, command: EditorCommand) -> some View {
    let hint = shortcut(command)

    return Button {
      CodeFinderState.shared.toggle(kind)
    } label: {
      Label {
        HStack(spacing: 6) {
          Text(command.title)
          if let hint { Text(hint).foregroundStyle(Palette.dim) }
        }
      } icon: {
        Image(systemName: command.symbol)
      }
    }
    .buttonStyle(ToolbarButtonStyle())
    .help(command.title)
  }

  private func openInEditor(_ path: String?) {
    guard let client = app.client, let folder = session.directory?.path else { return }

    Task {
      do {
        try await ExternalEditor.open(client: client, folder: folder, path: path)
      } catch {
        editorProblem = ExternalEditor.message(error)
      }
    }
  }

  private func leave(_ page: URL) {
    let key = page.pathComponents.last

    if let key, app.dashboard?.conversations.contains(where: { $0.key == key }) == true {
      app.show([.conversation(key)])
    } else if let link = DeepLink.fromPath(page.path()) {
      app.open(link)
    }
  }
}

struct CodeGhost: View {
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  @Environment(\.paneWidth) private var paneWidth

  var body: some View {
    HStack(spacing: 0) {
      if !paneStore.ownsSidebar(pane) { CodeSidebarGhost().inlineSidebar(in: paneWidth) }

      if CodeSession.of(pane?.id ?? paneStore.docked.id).unpicked { Color.clear } else { EditorGhost() }
    }
    .editorFrame(docked: pane == nil)
  }
}

extension View {
  func editorTabStrip() -> some View {
    frame(height: 37)
      .windowSurface(Palette.named("sidebar"), in: .rect)
      .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  fileprivate func editorFrame(docked: Bool) -> some View {
    let shape = RoundedRectangle(cornerRadius: docked ? 18 : 0)

    return windowSurface(Palette.panel, in: shape)
      .clipShape(shape)
      .overlay { if docked { shape.strokeBorder(Palette.borderSubtle) } }
      .padding([.horizontal, .bottom], docked ? Space.sm : 0)
      .padding(.top, docked ? Space.sm - ToolbarButtonStyle.itemGap : 0)
  }

  @ViewBuilder fileprivate func inlineSidebar(in paneWidth: Double?) -> some View {
    padding(.top, Space.sm)
      .frame(width: PaneLook.sidebarWidth(in: paneWidth))
      .windowSurface(Palette.named("sidebar"), in: .rect)

    Rectangle().fill(Palette.borderSubtle).frame(width: 1)
  }
}

private struct EditorHeader: View {
  let session: CodeSession

  var body: some View {
    let editor = session.editor

    ScrollViewReader { strip in
      ScrollView(.horizontal) {
        HStack(spacing: Space.xxs) {
          ForEach(editor.tabs) { tab in
            EditorTab(tab: tab, editor: editor)
              .paneLiftable(
                tab.path, name: tab.name, landed: { CodeSession.of($0).take(tab.path, from: session) },
                pages: { session.pages(at: tab.path) })
          }
        }
        .padding(.horizontal, Space.sm)
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)
      .onChange(of: editor.active.map { [$0] + editor.tabs.map(\.id) }, initial: true) {
        guard let active = editor.active else { return }

        Task { strip.scrollTo(active) }
      }
    }
    .editorTabStrip()
  }
}

private struct EditorTab: View {
  let tab: EditorTabsReport.Tab
  let editor: EditorBridge
  @State private var hovered = false

  var body: some View {
    let active = tab.path == editor.active

    HStack(spacing: Space.xs) {
      Button {
        editor.openTab(tab.path)
      } label: {
        HStack(spacing: Space.xs) {
          FileTypeIcon(path: tab.path, size: 13)
          Text(tab.name).lineLimit(1)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Button("Close \(tab.name)", systemImage: "xmark") { editor.closeTab(tab.path) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 9, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 14, height: 14)
        .opacity(hovered || active ? 1 : 0)
        .hint("Close \(tab.name)")
    }
    .font(.desk(.row))
    .foregroundStyle(active ? Palette.text : Palette.muted)
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.xs)
    .frame(height: 28)
    .background(Palette.text.opacity(active ? 0.09 : hovered ? 0.05 : 0), in: .rect(cornerRadius: 8))
    .onHover { hovered = $0 }
    .help(tab.folder.map { "\($0)/\(tab.name)" } ?? tab.path)
    .itemActions {
      Button("Close", systemImage: "xmark") { editor.closeTab(tab.path) }
      Button("Close others", systemImage: "xmark.square") { editor.closeOtherTabs(tab.path) }
        .disabled(editor.tabs.count < 2)
      Divider()

      if active {
        Button(EditorCommand.commentFile.title, systemImage: EditorCommand.commentFile.symbol) {
          editor.run(.commentFile)
        }
      }

      Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(tab.path) }
    }
    .accessibilityAddTraits(active ? .isSelected : [])
  }
}

private struct PickFile: View {
  let shortcut: String?
  let find: () -> Void

  var body: some View {
    ContentUnavailableView {
      Label("Pick a file", systemImage: "doc.text")
    } description: {
      Text(
        shortcut.map { "Choose one in the file tree, or press \($0) to find one." } ?? "Choose one in the file tree.")
    } actions: {
      Button("Find file", systemImage: EditorCommand.findFiles.symbol, action: find)
        .buttonStyle(BoardButtonStyle())
    }
  }
}

private struct CannotPreview: View {
  let file: EditorUnavailable
  let opens: Bool
  let finder: Bool
  let open: () -> Void
  let reveal: () -> Void

  var body: some View {
    ContentUnavailableView {
      Label("Can't open \((file.path as NSString).lastPathComponent)", systemImage: "eye.slash")
    } description: {
      Text(file.reason)
    } actions: {
      HStack(spacing: Space.sm) {
        if opens {
          Button(action: open) {
            Label {
              Text("Open in \(ExternalEditor.name)")
            } icon: {
              ExternalEditor.mark.resizable().renderingMode(.template).scaledToFit().frame(width: 15, height: 15)
            }
          }
        }

        if finder { Button("Show in Finder", systemImage: "folder", action: reveal) }
      }
      .buttonStyle(BoardButtonStyle())
    }
  }
}

private struct SelectionBar: View {
  let editor: EditorBridge

  var body: some View {
    HStack(spacing: Space.xxs) {
      ForEach([EditorCommand.comment, .explain, .fix, .definition], id: \.self) { command in
        Button {
          editor.run(command)
        } label: {
          Label(command.title, systemImage: command.symbol)
            .font(.desk(.caption, weight: .medium))
            .foregroundStyle(Palette.text)
            .padding(.horizontal, Space.sm)
            .frame(height: 32)
            .contentShape(.capsule)
        }
        .buttonStyle(.plain)
      }
    }
    .padding(Space.xxs)
    .controlGlass(in: .capsule)
    .padding(.bottom, Space.xxxl + Space.sm)
    .transition(.move(edge: .bottom).combined(with: .opacity))
  }
}
