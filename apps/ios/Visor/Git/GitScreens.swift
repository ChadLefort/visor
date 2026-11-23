import SwiftUI
import VisorKit

extension GitTarget {
  /// A hosted Git page of the web app for this checkout, which leaves out what the app's bar replaces.
  func page(_ path: String, on client: VisorClient, _ query: [URLQueryItem]) -> URL? {
    var parts = URLComponents(url: client.server.origin, resolvingAgainstBaseURL: false)

    let checkout =
      switch self {
      case .conversation(let key): URLQueryItem(name: "key", value: key)
      case .folder(let folder): URLQueryItem(name: "folder", value: folder)
      }

    parts?.path = path
    parts?.queryItems = [checkout] + query + [URLQueryItem(name: "phone", value: "true")]

    return parts?.url
  }

  /// The folder a hosted page's comments name, for a Code folder.
  var folder: String {
    if case .folder(let folder) = self { return folder }

    return ""
  }
}

/// One changed file's diff in the web app's page, where each hunk stages, unstages or discards, with
/// its staged or unstaged side to pick and the whole file's actions in the bar.
struct GitFileScreen: View {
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
    _page = State(initialValue: EditorBridge(folder: git.target.folder, menu: []))
  }

  private var isStaged: Bool { side == "staged" }

  var body: some View {
    HostedGitPage(page: page, client: client, url: url, failure: "Can't show the diff")
      .navigationTitle((path as NSString).lastPathComponent)
      .navigationSubtitle(subtitle)
      .pinnedBar(.top) {
        Picker("Side", selection: $side) {
          Text("Unstaged").tag("unstaged")
          Text("Staged").tag("staged")
        }
        .pickerStyle(.segmented)
      }
      .onChange(of: side) { page.showSide(side) }
      .onChange(of: page.gitFile) {
        if let reported = page.gitFile?.side { side = reported }
        Task { await git.refresh(client) }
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
              await git.run(isStaged ? .unstage([path]) : .stage([path]), client)
              await page.refresh()
            }
          }
          .buttonStyle(.glassProminent)
        }
        .disabled(git.working)
      }
  }

  private var subtitle: String {
    let folder = (path as NSString).deletingLastPathComponent
    let hunks = page.gitFile.map { "\($0.hunks) \($0.hunks == 1 ? "hunk" : "hunks") \(side)" }

    return [folder.isEmpty ? nil : folder, hunks].compactMap { $0 }.joined(separator: " · ")
  }

  private var url: URL? {
    git.target.page(
      "/git/file", on: client, [URLQueryItem(name: "path", value: path), URLQueryItem(name: "side", value: side)])
  }
}

/// A commit full screen: its message and every file's diff in the web app's page, the Files sheet to
/// jump to one, and the files before and after the one in view.
struct GitCommitScreen: View {
  let git: GitModel
  let client: VisorClient
  let commit: GitCommitRef
  @State private var page: EditorBridge
  @State private var picking = false

  init(git: GitModel, client: VisorClient, commit: GitCommitRef) {
    self.git = git
    self.client = client
    self.commit = commit
    _page = State(initialValue: EditorBridge(folder: git.target.folder, menu: []))
  }

  var body: some View {
    let files = page.commit?.files ?? []

    HostedGitPage(
      page: page, client: client,
      url: git.target.page("/git/commit", on: client, [URLQueryItem(name: "id", value: commit.id)]),
      failure: "Can't show the commit"
    )
    .navigationTitle(commit.short)
    .navigationSubtitle(files.isEmpty ? commit.subject : GitCommitScreen.counts(files))
    .sheet(isPresented: $picking) {
      ChangedFilesSheet(files: files, current: page.commit?.active, pick: page.showFile)
    }
    .pinnedBar(.bottom, inset: false) {
      if !files.isEmpty {
        GitActionBar {
          Button("Previous file", systemImage: "chevron.up") { step(files, by: -1) }
            .labelStyle(.iconOnly)
          Button("Files", systemImage: "list.bullet.indent") { picking = true }
          Button("Next file", systemImage: "chevron.down") { step(files, by: 1) }
            .labelStyle(.iconOnly)
        }
      }
    }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Menu("Commit options", systemImage: "ellipsis") {
          // In a chat, Visor answers there; from a Code folder, in a chat it starts in the folder.
          Button("Ask Visor about this commit", systemImage: "sparkles") {
            Task { await git.askVisor(.explain, commit: commit.id, client) }
          }
          Button("Copy commit ID", systemImage: "doc.on.doc") { UIPasteboard.general.string = commit.id }
          Button("Refresh", systemImage: "arrow.clockwise") { Task { await page.refresh() } }
        }
      }
    }
  }

  private func step(_ files: [DiffChangesReport.File], by offset: Int) {
    let index = files.firstIndex { $0.path == page.commit?.active } ?? (offset > 0 ? -1 : files.count)
    let next = index + offset

    guard files.indices.contains(next) else { return }

    page.showFile(files[next].path)
  }

  static func counts(_ files: [DiffChangesReport.File]) -> String {
    let added = files.map(\.added).reduce(0, +)
    let removed = files.map(\.removed).reduce(0, +)

    return "\(files.count) \(files.count == 1 ? "file" : "files") · +\(added) −\(removed)"
  }
}

/// A hosted Git page under the app's bar, or why it can't show.
struct HostedGitPage: View {
  let page: EditorBridge
  let client: VisorClient
  let url: URL?
  let failure: String

  var body: some View {
    Group {
      if let url {
        EditorWebView(url: url, client: client, editor: page).ignoresSafeArea(edges: .bottom)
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
    .navigationBarTitleDisplayMode(.inline)
    .toolbar(.hidden, for: .tabBar)
    .commentSheets(page)
  }
}

/// The floating glass bar of a Git screen's actions.
struct GitActionBar<Content: View>: View {
  @ViewBuilder let content: Content

  var body: some View {
    GlassEffectContainer {
      HStack(spacing: 8) { content }
        .padding(.horizontal, 6)
        .padding(.vertical, 6)
        .glassEffect(Palette.glass.interactive(), in: .capsule)
    }
    .padding(.bottom, 8)
    .frame(maxWidth: .infinity)
  }
}
