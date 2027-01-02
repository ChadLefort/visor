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
        if editor.ready, !pushed, pane != nil || !(editor.tabsReported && editor.tabs.isEmpty) {
          EditorHeader(session: session, flush: pane == nil ? [] : usesWindowSidebar ? .horizontal : .trailing) {
            if pane != nil, !usesWindowSidebar { treeToggle.bar(.leading) }
          } trailing: {
            if pane != nil {
              HStack(spacing: 0) { toolButtons(editor) }
                .pageToolGroup(in: EditorTabLook.shape(flush: .trailing))
                .vimControls(.pageTools)
            }
          }
        }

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
    .paneValue(\.pageHistory, pushed ? nil : fileHistory(editor))
    .pageTools(column: .full) {
      if !pushed, pane == nil {
        if !usesWindowSidebar { treeToggle }
        if editor.ready || session.git != nil { PageToolGroup { toolButtons(editor) } }
      }
    }
    .placeTitle(.code, session.directory?.name)
    .editorFailureAlert($editorProblem)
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
    let page = app.client.flatMap { client in
      session.directory.flatMap { CodeSession.page(client, directory: $0.path, file: session.opening) }
    }
    let answered = editor.ready || editor.tabsReported || editor.problem != nil
    let listing = app.client != nil && session.directories.loading && session.directories.value?.isEmpty != true
    let waits = !pushed && (page == nil ? listing : !answered)

    return Group {
      if pushed {
        Color.clear
      } else if let client = app.client, let shown = session.directory, let page {
        editorPage(editor, url: page, client: client, directory: shown)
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

    return CodeWebView(session: session, url: url, client: client, editor: editor, leave: leave)
      .id("\(ObjectIdentifier(editor)) \(attempt)")
      .opacity(shown ? 1 : 0)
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

  @ViewBuilder private func toolButtons(_ editor: EditorBridge) -> some View {
    if editor.ready {
      finderTool(.files, command: .findFiles)
      finderTool(.grep, command: .search)

      if !editor.threads.isEmpty {
        Button("Comments", systemImage: "text.bubble") { editor.listing = true }
          .hint(editor.threads.open > 0 ? "Comments, \(editor.threads.open) open" : "Comments")
      }
    }

    if session.git != nil {
      Button {
        session.gitOpen.toggle()
      } label: {
        Label {
          Text("Changes")
        } icon: {
          Image.gitBranch
        }
      }
      .modifier(CodeGitHint(session: session))
    }
  }

  private func shortcut(_ command: EditorCommand) -> String? {
    let action = KeyMap.action(command == .findFiles ? "app.find-files" : "app.search-code")

    return action.flatMap { KeyBindings(app.dashboard).keys($0).first }.map(KeyAction.label)
  }

  private func finderTool(_ kind: CodeFinderState.PickerKind, command: EditorCommand) -> some View {
    Button(command.title, systemImage: command.symbol) { CodeFinderState.shared.toggle(kind) }
      .hint(command.title, keys: shortcut(command))
  }

  private func openInEditor(_ path: String?) {
    guard let client = app.client, let folder = session.directory?.path else { return }

    ExternalEditor.open(client: client, folder: folder, path: path, failure: $editorProblem)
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
  func editorTabStrip(flush: Edge.Set) -> some View {
    padding(Edge.Set.horizontal.subtracting(flush), EditorTabLook.inset)
      .frame(maxWidth: .infinity, alignment: .leading)
      .frame(height: EditorTabLook.height + EditorTabLook.inset * 2)
      .windowSurface(Palette.named("sidebar"), in: .rect)
      .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  fileprivate func editorFrame(docked: Bool) -> some View {
    let shape = RoundedRectangle(cornerRadius: docked ? 18 : 0)

    return windowSurface(Palette.panel, in: shape)
      .clipShape(shape)
      .containerShape(shape)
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

enum EditorTabLook {
  static let height: CGFloat = 28
  static let inset: CGFloat = 5

  private static let radius: CGFloat = 8

  static func shape(flush: HorizontalEdge?) -> AnyShape {
    guard let flush else { return AnyShape(ConcentricRectangle(corners: .concentric(minimum: .fixed(radius)))) }

    let left = flush == .leading ? 0 : radius
    let right = flush == .leading ? radius : 0

    return AnyShape(
      UnevenRoundedRectangle(
        topLeadingRadius: left, bottomLeadingRadius: left, bottomTrailingRadius: right, topTrailingRadius: right,
        style: .continuous))
  }
}

private struct EditorHeader<Leading: View, Trailing: View>: View {
  let session: CodeSession
  let flush: Edge.Set
  @ViewBuilder let leading: Leading
  @ViewBuilder let trailing: Trailing

  var body: some View {
    let editor = session.editor

    HStack(spacing: Space.xs) {
      leading

      ScrollViewReader { strip in
        ScrollView(.horizontal) {
          HStack(spacing: Space.xxs) {
            ForEach(editor.tabs) { tab in
              EditorTab(tab: tab, editor: editor, flush: flush.contains(.leading) && tab.id == editor.tabs.first?.id)
                .paneLiftable(
                  tab.path, name: tab.name, landed: { CodeSession.of($0).take(tab.path, from: session) },
                  pages: { session.pages(at: tab.path) }
                )
                .rowClick { editor.openTab(tab.path) }
            }
          }
        }
        .scrollIndicators(.hidden)
        .scrollEdgeFades(.horizontal)
        .onChange(of: editor.active.map { [$0] + editor.tabs.map(\.id) }, initial: true) {
          guard let active = editor.active else { return }

          Task { strip.scrollTo(active) }
        }
      }

      trailing.fixedSize()
    }
    .editorTabStrip(flush: flush)
  }
}

private struct EditorTab: View {
  let tab: EditorTabsReport.Tab
  let editor: EditorBridge
  let flush: Bool
  @State private var hovered = false

  var body: some View {
    let active = tab.path == editor.active

    HStack(spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        FileTypeIcon(path: tab.path, size: 13)
        Text(tab.name).lineLimit(1)
      }
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default) { editor.openTab(tab.path) }

      Button("Close \(tab.name)", systemImage: "xmark") { editor.closeTab(tab.path) }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 9, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 14, height: 14)
        .opacity(hovered || active ? 1 : 0)
        .hint("Close \(tab.name)")
    }
    .font(.desk(.body))
    .foregroundStyle(active ? Palette.text : Palette.muted)
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.xs)
    .frame(height: EditorTabLook.height)
    .background(
      Palette.text.opacity(active ? 0.09 : hovered ? 0.05 : 0), in: EditorTabLook.shape(flush: flush ? .leading : nil)
    )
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
            .font(.desk(.note, weight: .medium))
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
