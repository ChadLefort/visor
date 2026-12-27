import SwiftUI
import VisorKit

extension GitTarget {
  func page(_ path: String, on client: VisorClient, _ query: [URLQueryItem]) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    let checkout =
      switch self {
      case .conversation(let key): URLQueryItem(name: "key", value: key)
      case .directory(let directory): URLQueryItem(name: "folder", value: directory)
      }

    parts?.path = path
    parts?.queryItems = [checkout] + query + [URLQueryItem(name: "phone", value: "true")]

    return parts?.url
  }

  var directory: String {
    if case .directory(let directory) = self { return directory }

    return ""
  }
}

struct GitFileScreen: View {
  @Environment(AppModel.self) private var app
  let git: GitModel
  let client: VisorClient
  let path: String
  @State private var side: String
  @State private var page: EditorBridge

  init(git: GitModel, client: VisorClient, path: String, staged: Bool) {
    self.git = git
    self.client = client
    self.path = path
    _side = State(initialValue: staged ? "staged" : "unstaged")
    _page = State(initialValue: EditorBridge(directory: git.target.directory, menu: []))
  }

  var body: some View {
    diff
      .pageTitle((path as NSString).lastPathComponent, subtitle: subtitle)
      .onChange(of: side) { page.showSide(side) }
      .onChange(of: page.gitFile) { Task { await git.refresh(app.queries(for: client)) } }
  }

  #if os(macOS)
    private var diff: some View {
      MacGitFileView(git: git, page: page, client: client, url: url, path: path, side: $side)
    }
  #else
    private var diff: some View {
      HostedGitPage(page: page, client: client, url: url, failure: "Can't show the diff")
        .pinnedBar(.top) {
          Picker("Side", selection: $side) {
            Text("Unstaged").tag("unstaged")
            Text("Staged").tag("staged")
          }
          .segmentedTabs(side)
        }
        .pinnedBar(.bottom, inset: false) {
          GitActionBar {
            if !isStaged {
              Button("Discard", systemImage: "arrow.uturn.backward", role: .destructive) {
                Task { await git.ask(.discard([path]), client) }
              }
              .accessibilityIdentifier("git-discard-file")
            }

            Button(isStaged ? "Unstage file" : "Stage file", systemImage: isStaged ? "minus.circle" : "plus.circle") {
              Task {
                await git.flip([path], staged: isStaged, client)
                await page.refresh()
              }
            }
            .glassButton(prominent: true)
          }
          .disabled(git.working)
        }
    }

    private var isStaged: Bool { side == "staged" }
  #endif

  private var subtitle: String {
    let directory = (path as NSString).deletingLastPathComponent
    let hunks = page.gitFile.map { "\($0.hunks) \($0.hunks == 1 ? "hunk" : "hunks") \(side)" }

    return [directory.isEmpty ? nil : directory, hunks].compactMap { $0 }.joined(separator: " · ")
  }

  private var url: URL? {
    git.target.page(
      "/git/file", on: client, [URLQueryItem(name: "path", value: path), URLQueryItem(name: "side", value: side)])
  }
}

struct GitCommitScreen: View {
  let git: GitModel
  let client: VisorClient
  let commit: GitCommitRef
  #if !os(macOS)
    @State private var page: EditorBridge
    @State private var picking = false
  #endif

  init(git: GitModel, client: VisorClient, commit: GitCommitRef) {
    self.git = git
    self.client = client
    self.commit = commit
    #if !os(macOS)
      _page = State(initialValue: EditorBridge(directory: git.target.directory, menu: []))
    #endif
  }

  var body: some View {
    #if os(macOS)
      MacGitCommitView(git: git, client: client, commit: commit)
    #else
      let files = page.commit?.files ?? []

      commitPage
        .pageTitle(commit.short, subtitle: files.isEmpty ? commit.subject : GitCommitScreen.counts(files))
        .sheet(isPresented: $picking) { filesPicker(files) }
        .pinnedBar(.bottom, inset: false) {
          if !files.isEmpty {
            GitActionBar {
              Button("Previous file", systemImage: "chevron.up") { step(files, by: -1) }
                .labelStyle(.iconOnly)
                .hint("Previous file")
              Button("Files", systemImage: "list.bullet.indent") { picking = true }
              Button("Next file", systemImage: "chevron.down") { step(files, by: 1) }
                .labelStyle(.iconOnly)
                .hint("Next file")
            }
          }
        }
        .toolbar {
          ToolbarItem(placement: .barTrailing) { commitMenu }
        }
    #endif
  }

  #if !os(macOS)
    private var commitPage: some View {
      HostedGitPage(
        page: page, client: client,
        url: git.target.page("/git/commit", on: client, [URLQueryItem(name: "id", value: commit.id)]),
        failure: "Can't show the commit"
      )
    }

    private var commitMenu: some View {
      Menu("Commit options", systemImage: "ellipsis") {
        NewPaneButton()

        Button("Ask Visor about this commit", systemImage: "sparkles") {
          Task { await git.askVisor(.explain, commit: commit.id, client) }
        }
        Button("Copy commit ID", systemImage: "doc.on.doc") { Clipboard.copy(commit.id) }
        Button("Refresh", systemImage: "arrow.clockwise") { Task { await page.refresh() } }
      }
    }

    private func filesPicker(_ files: [DiffChangesReport.File]) -> some View {
      ChangedFilesSheet(files: files, current: page.commit?.active, pick: page.showFile)
    }

    private func step(_ files: [DiffChangesReport.File], by offset: Int) {
      let index = files.firstIndex { $0.path == page.commit?.active } ?? (offset > 0 ? -1 : files.count)
      let next = index + offset

      guard files.indices.contains(next) else { return }

      page.showFile(files[next].path)
    }
  #endif

  static func counts(_ files: [DiffChangesReport.File]) -> String {
    let added = files.map(\.added).reduce(0, +)
    let removed = files.map(\.removed).reduce(0, +)

    return "\(files.count) \(files.count == 1 ? "file" : "files") · +\(added) −\(removed)"
  }
}

struct HostedGitPage: View {
  let page: EditorBridge
  let client: VisorClient
  let url: URL?
  let failure: String

  var body: some View {
    Group {
      if let url {
        EditorPage(url: url, client: client, editor: page).ignoresSafeArea(edges: .bottom)
      } else {
        ContentUnavailableView("Not connected", systemImage: "network.slash")
      }
    }
    .screenBackground()
    .overlay {
      if let problem = page.problem {
        ContentUnavailableView(failure, systemImage: "exclamationmark.triangle", description: Text(problem))
      }
    }
    .bridgeProbes(page)
    .inlineBarTitle()
    .hidesTabBar()
    .commentSheets(page)
  }
}

struct GitActionBar<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    GlassEffectContainer {
      HStack(spacing: 8) { content }
        .padding(.horizontal, 6)
        .padding(.vertical, 6)
        .controlGlass(in: .capsule)
    }
    .padding(.bottom, 8)
    .frame(maxWidth: .infinity)
  }
}
