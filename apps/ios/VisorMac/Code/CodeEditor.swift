import AppKit
import SwiftUI
import VisorKit
import WebKit

struct CodeView: View {
  var body: some View { CodeEditor(directory: nil, file: nil) }
}

struct DirectoryView: View {
  let directory: CodeDirectory

  var body: some View { CodeEditor(directory: directory, file: nil) }
}

struct EditorScreen: View {
  let directory: CodeDirectory
  let path: String

  var body: some View { CodeEditor(directory: directory, file: path) }
}

private struct CodeEditor: View {
  @Environment(AppModel.self) private var app
  let directory: CodeDirectory?
  let file: String?
  private let session = CodeSession.shared
  @State private var attempt = 0
  @Environment(\.isPresented) private var pushed
  @Environment(\.dismiss) private var dismiss
  @State private var editorProblem: String?

  var body: some View {
    let editor = session.editor

    VStack(spacing: 0) {
      if editor.ready && !pushed { EditorHeader(editor: editor) }

      Group {
        if pushed {
          Color.clear
        } else if let client = app.client, let shown = session.directory, let url = page(client, shown) {
          CodeWebView(url: url, client: client, editor: editor, leave: leave)
            .id("\(ObjectIdentifier(editor)) \(attempt)")
            .opacity(editor.ready ? 1 : 0)
            .overlay {
              if !editor.ready && editor.problem == nil { EditorGhost() }
            }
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
    }
    .animation(DeskMotion.enter, value: editor.ready)
    .windowSurface(Palette.panel, in: .rect(cornerRadius: Self.radius))
    .clipShape(.rect(cornerRadius: Self.radius))
    .overlay { RoundedRectangle(cornerRadius: Self.radius).strokeBorder(Palette.borderSubtle) }
    .padding([.horizontal, .bottom], Space.sm)
    .overlay {
      if let problem = editor.problem {
        ContentUnavailableView {
          Label("Can't open the editor", systemImage: "exclamationmark.triangle")
        } description: {
          Text(problem)
        } actions: {
          Button("Try again") {
            editor.problem = nil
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
    .onChange(of: editor.ready) { if editor.ready { session.pageReady() } }
    .pageTitle(title, subtitle: subtitle)
    .toolbar { if editor.ready && !pushed { tools(editor) } }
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

  private var title: String {
    session.editor.active.map { ($0 as NSString).lastPathComponent } ?? session.directory?.name ?? "Code"
  }

  private var subtitle: String? {
    guard let name = session.directory?.name else { return nil }

    let folders = session.editor.active.map { ($0 as NSString).deletingLastPathComponent } ?? ""

    return ([name] + folders.split(separator: "/").map(String.init) + [title]).joined(separator: " › ")
  }

  @ToolbarContentBuilder private func tools(_ editor: EditorBridge) -> some ToolbarContent {
    ToolbarItem(placement: .primaryAction) { tool(.findFiles, editor) }
      .sharedBackgroundVisibility(.hidden)

    ToolbarSpacer(.fixed)

    ToolbarItem(placement: .primaryAction) { tool(.search, editor) }
      .sharedBackgroundVisibility(.hidden)

    if !editor.threads.isEmpty {
      ToolbarSpacer(.fixed)

      ToolbarItem(placement: .primaryAction) {
        Button(editor.threads.open > 0 ? "Comments \(editor.threads.open)" : "Comments", systemImage: "text.bubble") {
          editor.listing = true
        }
        .buttonStyle(ToolbarButtonStyle())
        .help("Comments")
      }
      .sharedBackgroundVisibility(.hidden)
    }

    if session.directory != nil {
      ToolbarSpacer(.fixed)

      ToolbarItem(placement: .primaryAction) {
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
      .sharedBackgroundVisibility(.hidden)
    }
  }

  private func tool(_ command: EditorCommand, _ editor: EditorBridge) -> some View {
    let action = KeyMap.action(command == .findFiles ? "app.find-files" : "app.search-code")
    let hint = action.flatMap { KeyBindings(app.dashboard).keys($0).first }.map(KeyAction.label)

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

  private func page(_ client: VisorClient, _ directory: CodeDirectory) -> URL? {
    client.codePage(
      [
        .init(name: "folder", value: directory.path), .init(name: "phone", value: "true"),
        .init(name: "mac", value: "true"),
      ] + (session.opening.map { [.init(name: "file", value: $0)] } ?? []))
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
    .frame(height: 48)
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
        .help("Close")
    }
    .font(.system(size: 13))
    .foregroundStyle(active ? Palette.text : Palette.muted)
    .padding(.leading, Space.sm)
    .padding(.trailing, Space.xs)
    .frame(height: 32)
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
  let url: URL
  let client: VisorClient
  let editor: EditorBridge
  let leave: @MainActor (URL) -> Void

  final class Coordinator {
    let navigation: EditorWebView.Coordinator
    let external: ExternalEditorHost
    var watching: [NSKeyValueObservation] = []
    var focused = false

    init(navigation: EditorWebView.Coordinator, external: ExternalEditorHost) {
      self.navigation = navigation
      self.external = external
    }
  }

  func makeCoordinator() -> Coordinator {
    Coordinator(
      navigation: EditorWebView.Coordinator(server: client.server, editor: editor),
      external: ExternalEditorHost(client: client))
  }

  func makeNSView(context: Context) -> WKWebView {
    let configuration = context.coordinator.navigation.configuration()

    context.coordinator.external.install(in: configuration.userContentController)
    EditorWindowLook.install(context.environment, in: configuration)

    let web = WKWebView(frame: .zero, configuration: configuration)
    let origin = client.server.origin

    web.navigationDelegate = context.coordinator.navigation
    EditorWindowLook.clear(web)
    #if DEBUG
      web.isInspectable = true
    #endif
    context.coordinator.watching = [
      web.observe(\.url) { [leave] web, _ in
        MainActor.assumeIsolated {
          guard let page = web.url, page.sameOrigin(as: origin), page.path() != "/code" else { return }

          leave(page)
          web.goBack()
        }
      }
    ]
    editor.load(url, in: web, client: client)

    return web
  }

  func updateNSView(_ web: WKWebView, context: Context) {
    EditorWindowLook.apply(context.environment, to: web)

    guard editor.ready, !context.coordinator.focused else { return }

    context.coordinator.focused = true
    web.window?.makeFirstResponder(web)
  }

  static func dismantleNSView(_ web: WKWebView, coordinator: Coordinator) {
    coordinator.navigation.release(web)
    ExternalEditorHost.remove(from: web.configuration.userContentController)
  }
}
