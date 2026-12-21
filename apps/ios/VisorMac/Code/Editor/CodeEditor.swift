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

  var body: some View { CodeEditor(directory: directory, file: path, pushed: true) }
}

private struct CodeEditor: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory?
  let file: String?
  let pushed: Bool
  @State private var attempt = 0
  @Environment(\.dismiss) private var dismiss
  @Environment(\.paneModel) private var pane
  @Environment(\.paneWidth) private var paneWidth
  @State private var editorProblem: String?
  @State private var paneTreeOpen = true

  private var session: CodeSession { CodeSession.of(pane?.id ?? PaneStore.shared.docked.id) }

  var body: some View {
    let editor = session.editor
    let radius = pane == nil ? Self.radius : 0
    let usesWindowSidebar = PaneStore.shared.ownsSidebar(pane)
    let showsInlineSidebar = !usesWindowSidebar && !pushed && paneTreeOpen

    HStack(spacing: 0) {
      if showsInlineSidebar {
        CodeSidebar(session: session, area: pane.map { .pane($0.id) } ?? .sidebar)
          .padding(.top, Space.sm)
          .frame(width: PaneLook.sidebarWidth(in: paneWidth))
          .windowSurface(Palette.named("sidebar"), in: .rect)

        Rectangle().fill(Palette.borderSubtle).frame(width: 1)
      }

      VStack(spacing: 0) {
        if editor.ready && !pushed { EditorHeader(editor: editor) }

        editorBody(editor)
      }
    }
    .animation(DeskMotion.enter, value: editor.ready)
    .windowSurface(Palette.panel, in: .rect(cornerRadius: radius))
    .clipShape(.rect(cornerRadius: radius))
    .overlay {
      if pane == nil { RoundedRectangle(cornerRadius: radius).strokeBorder(Palette.borderSubtle) }
    }
    .padding([.horizontal, .bottom], pane == nil ? Space.sm : 0)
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
    .pageTitle(title, subtitle: subtitle)
    .pageTools {
      if !pushed {
        if !usesWindowSidebar { treeToggle }
        if editor.ready { tools(editor) }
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
      await session.show(directory, file: file, client: app.client)
      if pushed { dismiss() }
    }
  }

  private static let radius: CGFloat = 18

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
      } else if session.directories.loading {
        EditorGhost()
      } else {
        ResourceStatus(resource: session.directories, failure: "Can't read the directories", ghosted: true)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onChange(of: bodyBranch, initial: true) { _, next in
      CodeLog.info(
        "bodyBranch=\(next) pushed=\(pushed) \(session.sessionLabel) pane=\(pane.map { String(describing: $0.id) } ?? "nil") docked=\(PaneStore.shared.docked.id) dir=\(session.directory?.name ?? "none")"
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
    let unpicked = covered && editor.tabsReported && editor.active == nil && session.pending == nil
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
          PickFile(shortcut: shortcut(.findFiles)) { editor.run(.findFiles) }
        } else if let unreadable {
          CannotPreview(file: unreadable, finder: showsFinder(client)) {
            openInEditor(unreadable.path)
          } reveal: {
            NSWorkspace.shared.activateFileViewerSelecting([
              URL(filePath: directory.path).appending(path: unreadable.path)
            ])
          }
        } else if !alive && editor.problem == nil {
          EditorGhost()
        }
      }
  }

  private func showsFinder(_ client: VisorClient) -> Bool {
    ExternalEditor.isThisMac(client.server.origin) && ExternalEditorPreferences.saved.editor != .system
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
    PageTool { tool(.findFiles, editor) }

    PageTool { tool(.search, editor) }

    if !editor.threads.isEmpty {
      PageTool {
        Button(editor.threads.open > 0 ? "Comments \(editor.threads.open)" : "Comments", systemImage: "text.bubble") {
          editor.listing = true
        }
        .buttonStyle(ToolbarButtonStyle())
        .help("Comments")
      }
    }

    if session.directory != nil {
      PageTool {
        Button {
          openInEditor(editor.active)
        } label: {
          Label {
            Text("Open in \(ExternalEditor.name)")
          } icon: {
            ExternalEditor.mark.resizable().renderingMode(.template).scaledToFit().frame(width: 15, height: 15)
          }
        }
        .buttonStyle(ToolbarButtonStyle())
        .help("Open the file in \(ExternalEditor.name)")
      }
    }
  }

  private func shortcut(_ command: EditorCommand) -> String? {
    let action = KeyMap.action(command == .findFiles ? "app.find-files" : "app.search-code")

    return action.flatMap { KeyBindings(app.dashboard).keys($0).first }.map(KeyAction.label)
  }

  private func tool(_ command: EditorCommand, _ editor: EditorBridge) -> some View {
    let hint = shortcut(command)

    return Button {
      editor.run(command)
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

private struct EditorHeader: View {
  let editor: EditorBridge

  var body: some View {
    ScrollView(.horizontal) {
      HStack(spacing: Space.xxs) {
        ForEach(editor.tabs) { tab in EditorTab(tab: tab, editor: editor) }
      }
      .padding(.horizontal, Space.sm)
    }
    .scrollIndicators(.hidden)
    .scrollEdgeFades(.horizontal)
    .frame(height: 37)
    .windowSurface(Palette.named("sidebar"), in: .rect)
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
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
    .font(.system(size: 14))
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
      Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(tab.path) }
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
      Button("Find File", systemImage: EditorCommand.findFiles.symbol, action: find)
        .buttonStyle(BoardButtonStyle())
    }
  }
}

private struct CannotPreview: View {
  let file: EditorUnavailable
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
        Button(action: open) {
          Label {
            Text("Open in \(ExternalEditor.name)")
          } icon: {
            ExternalEditor.mark.resizable().renderingMode(.template).scaledToFit().frame(width: 15, height: 15)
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
            .font(.system(size: 12, weight: .medium))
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

private struct CodeWebView: NSViewRepresentable {
  let session: CodeSession
  let url: URL
  let client: VisorClient
  let editor: EditorBridge
  let leave: @MainActor (URL) -> Void

  func makeNSView(context: Context) -> EditorBox {
    _ = session.webView(
      url: url, client: client, editor: editor, environment: context.environment, leave: leave)
    let box = EditorBox(session: session)

    session.registerBox(box, reason: "make")

    return box
  }

  func updateNSView(_ box: EditorBox, context: Context) {
    let web = session.webView(
      url: url, client: client, editor: editor, environment: context.environment, leave: leave)

    box.session = session
    session.registerBox(box, reason: "update")
    session.updateWebView(web, environment: context.environment, editor: editor)
  }

  static func dismantleNSView(_ box: EditorBox, coordinator: ()) {
    box.session?.unregisterBox(box)
  }
}

/// Hosts the session's shared WKWebView. The session owns placement across boxes so an older box
/// still exiting a transition can never steal the web view back from a newer in-window box.
final class EditorBox: NSView {
  private static var nextID = 0
  let label: String
  weak var session: CodeSession?

  init(session: CodeSession) {
    Self.nextID += 1
    self.label = "box#\(Self.nextID)"
    self.session = session
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    let win = window.map { "win#\($0.windowNumber)" } ?? "none"
    CodeLog.info("box window \(label) win=\(win)")
    session?.boxMovedToWindow(self)
  }

  func attach(_ web: WKWebView) {
    for view in subviews where view !== web { view.removeFromSuperview() }

    guard web.superview !== self else { return }

    web.removeFromSuperview()
    web.translatesAutoresizingMaskIntoConstraints = false
    addSubview(web)
    NSLayoutConstraint.activate([
      web.leadingAnchor.constraint(equalTo: leadingAnchor),
      web.trailingAnchor.constraint(equalTo: trailingAnchor),
      web.topAnchor.constraint(equalTo: topAnchor),
      web.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
  }
}
