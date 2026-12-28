import SwiftUI
import VisorKit
import WebKit

extension ArtifactSummary.Kind {
  var symbol: String {
    switch self {
    case .html: "doc.richtext"
    case .markdown: "doc.text"
    case .svg: "photo"
    case .mermaid: "point.3.connected.trianglepath.dotted"
    case .other: "doc"
    }
  }
}

extension EnvironmentValues {
  @Entry var artifactCardWidth: CGFloat?
}

struct ArtifactCard: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openArtifact) private var openArtifact
  @Environment(\.artifactCardWidth) private var widest
  let saved: SavedArtifact

  var body: some View {
    let artifact = saved.summary(in: model.artifacts)

    Button {
      // oxlint-disable-next-line visor/comments
      // A composer still focused under the sheet takes the viewer's first tap, so its More menu wouldn't open.
      app.dropFieldFocus()
      openArtifact?.open(saved.id, nil)
    } label: {
      HStack(spacing: 12) {
        Image(systemName: artifact?.kind.symbol ?? "doc")
          .font(ChatFont.title3)
          .foregroundStyle(artifact == nil ? Palette.dim : Palette.accent)
          .frame(width: 40, height: 40)
          .background(Palette.panelLight, in: .rect(cornerRadius: 10))

        VStack(alignment: .leading, spacing: 2) {
          Text(saved.title).font(ChatFont.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
          Text(detail(artifact)).font(ChatFont.footnote).foregroundStyle(Palette.muted)
        }

        Spacer(minLength: 0)
      }
      .padding(12)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(artifact == nil)
    .background(Palette.panel, in: .rect(cornerRadius: 14))
    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle))
    .frame(maxWidth: widest, alignment: .leading)
    .accessibilityLabel(artifact == nil ? "\(saved.title), deleted" : "Open \(saved.title)")
  }

  private func detail(_ artifact: ArtifactSummary?) -> String {
    guard let artifact else { return "Deleted" }

    return saved.version > 1 ? "\(artifact.kindLabel) · version \(saved.version)" : artifact.kindLabel
  }
}

nonisolated struct OpenArtifact: Equatable {
  let conversation: String
  let open: @MainActor @Sendable (_ id: String, _ version: Int?) -> Void

  static func == (left: Self, right: Self) -> Bool { left.conversation == right.conversation }
}

extension EnvironmentValues {
  @Entry var openArtifact: OpenArtifact? = nil
}

extension View {
  // oxlint-disable-next-line visor/comments
  // Presented from a transcript row, the viewer was rebuilt, page and all, when a keyboard left or its More menu
  // opened, so the conversation presents it.
  func presentsArtifacts() -> some View { modifier(ArtifactPresenter()) }
}

private struct OpenedArtifact: Identifiable {
  let id = UUID()
  let artifact: String
  let version: Int?
}

private struct ArtifactPresenter: ViewModifier {
  @Environment(ConversationModel.self) private var model
  @State private var opened: OpenedArtifact?

  func body(content: Content) -> some View {
    content
      .environment(
        \.openArtifact, OpenArtifact(conversation: model.key) { opened = OpenedArtifact(artifact: $0, version: $1) }
      )
      .detailSheet(item: $opened) { ArtifactViewer(id: $0.artifact, version: $0.version).environment(model) }
  }
}

struct ClaudeArtifactCard: View {
  @Environment(\.openURL) private var openURL
  let artifact: ClaudeArtifact

  var body: some View {
    let destination = artifact.destination

    Button {
      if let destination { openURL(destination) }
    } label: {
      HStack(spacing: 12) {
        Image(systemName: "doc.richtext")
          .font(ChatFont.title3)
          .foregroundStyle(destination == nil ? Palette.dim : Palette.accent)
          .frame(width: 40, height: 40)
          .background(Palette.panelLight, in: .rect(cornerRadius: 10))

        VStack(alignment: .leading, spacing: 2) {
          Text(artifact.title).font(ChatFont.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
          Text("claude.ai").font(ChatFont.footnote).foregroundStyle(Palette.muted)
        }

        Spacer(minLength: 0)

        Image(systemName: "arrow.up.right")
          .font(ChatFont.footnote.weight(.semibold))
          .foregroundStyle(Palette.dim)
      }
      .padding(12)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(destination == nil)
    .background(Palette.panel, in: .rect(cornerRadius: 14))
    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle))
    .accessibilityLabel("Open \(artifact.title) on claude.ai")
  }
}

struct ArtifactViewer: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  private let dismiss = DetailDismiss()
  let id: String
  @State private var chosen: String?
  @State private var version: Int?
  @State private var deleting = false

  init(id: String, version: Int? = nil) {
    self.id = id
    _version = State(initialValue: version)
  }

  var body: some View {
    let artifact = model.artifacts.first { $0.id == (chosen ?? id) }

    #if os(macOS)
      DrawerPage(artifact?.title ?? "Artifact", subtitle: artifact.map(subtitle)) {
        if let artifact { deskActions(artifact) }
      } content: {
        page(artifact)
      }
      .environment(\.mediaClient, .resolved(model.client))
      .confirmsDeletion(of: artifact, isPresented: $deleting) { delete($0) }
    #else
      NavigationStack {
        page(artifact)
          .screenBackground()
          .navigationTitle(artifact?.title ?? "Artifact")
          .navigationSubtitle(artifact.map(subtitle) ?? "")
          .inlineBarTitle()
          .barBackground(Palette.bg)
          .toolbar {
            ToolbarItem(placement: .barClose) {
              Button("Close", systemImage: "xmark") { dismiss() }
            }

            if let artifact {
              ToolbarItem(placement: .barTrailing) { menu(artifact) }
            }
          }
      }
      .tint(Palette.accent)
      .environment(\.mediaClient, .resolved(model.client))
    #endif
  }

  private func page(_ artifact: ArtifactSummary?) -> some View {
    Group {
      if let artifact, let client = model.client {
        let path = VisorClient.artifactPath(model.key, artifact.id, version: version ?? artifact.versions.first)

        if artifact.kind == .markdown {
          MarkdownArtifact(path: path, client: client).id(path)
        } else if let url = client.address(path) {
          ArtifactPage(url: url, client: client).id(url)
        }
      } else {
        ContentUnavailableView("Artifact deleted", systemImage: "trash")
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func subtitle(_ artifact: ArtifactSummary) -> String {
    [artifact.kindLabel, version.map { "version \($0)" } ?? updated(artifact)].compactMap { $0 }
      .joined(separator: " · ")
  }

  private func updated(_ artifact: ArtifactSummary) -> String? {
    #if os(macOS)
      artifact.updated?.formatted(.dateTime.month(.abbreviated).day().hour().minute())
    #else
      artifact.updated?.ago
    #endif
  }

  private func delete(_ artifact: ArtifactSummary) {
    model.perform("Couldn't delete the artifact") { [key = model.key, id = artifact.id] in
      try await $0.deleteArtifact(key, id)
    }
    dismiss()
  }

  #if os(macOS)
    @ViewBuilder private func deskActions(_ artifact: ArtifactSummary) -> some View {
      let artifacts = model.artifacts

      Group {
        if artifacts.count > 1 {
          Menu("Artifacts", systemImage: "list.bullet") {
            Picker(
              "Artifact",
              selection: Binding(
                get: { artifact.id },
                set: {
                  chosen = $0
                  version = nil
                })
            ) {
              ForEach(artifacts) { Text($0.title).tag($0.id) }
            }
            .pickerStyle(.inline)
          }
          .labelStyle(.iconOnly)
          .hint("Show another artifact")
        }

        if artifact.versions.count > 1 {
          Menu(version.map { "Version \($0)" } ?? "Version \(artifact.versions[0]) (latest)") { versions(artifact) }
        }

        if let client = model.client,
          let url = client.address(VisorClient.artifactPath(model.key, artifact.id, version: version))
        {
          Button("Open", systemImage: "arrow.up.right.square") {
            dismiss()
            openURL(url)
          }
          .help("Open it in the browser")
        }

        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
      }
      .menuStyle(.button)
      .menuIndicator(.hidden)
      .buttonStyle(DrawerToolStyle())
      .fixedSize()
    }
  #endif

  private func versions(_ artifact: ArtifactSummary) -> some View {
    Picker("Version", selection: $version) {
      ForEach(Array(artifact.versions.enumerated()), id: \.element) { index, item in
        Text(index == 0 ? "Version \(item) (latest)" : "Version \(item)").tag(index == 0 ? nil : Optional(item))
      }
    }
  }

  #if !os(macOS)
    private func menu(_ artifact: ArtifactSummary) -> some View {
      Menu("More", systemImage: "ellipsis") {
        if artifact.versions.count > 1 { versions(artifact) }

        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
      }
      .confirmsDeletion(of: artifact, isPresented: $deleting) { delete($0) }
    }
  #endif
}

extension View {
  fileprivate func confirmsDeletion(
    of artifact: ArtifactSummary?, isPresented: Binding<Bool>, delete: @escaping (ArtifactSummary) -> Void
  ) -> some View {
    confirmationDialog(
      "Delete “\(artifact?.title ?? "Artifact")”?", isPresented: isPresented, titleVisibility: .visible,
      presenting: artifact
    ) { artifact in
      Button("Delete", role: .destructive) { delete(artifact) }
    } message: { artifact in
      Text(
        "\(artifact.versions.count > 1 ? "All \(artifact.versions.count) versions are deleted." : "The artifact is deleted.") Its card stays in the conversation but no longer opens."
      )
    }
  }
}

private struct MarkdownArtifact: View {
  let path: String
  let client: VisorClient
  @State private var text = Resource<String>()

  var body: some View {
    Group {
      if let value = text.value {
        ScrollView {
          MarkdownText(text: value, images: .local)
            .textSelection(.enabled)
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollEdgeFades()
      } else if let problem = text.problem {
        ArtifactProblem(problem: problem) { text = Resource() }
      } else {
        LoadingRing()
      }
    }
    .task(id: ObjectIdentifier(text)) {
      await text.load(client) { String(decoding: try await $0.download(path), as: UTF8.self) }
    }
  }
}

struct ArtifactProblem: View {
  let problem: String
  let retry: () -> Void

  var body: some View {
    ContentUnavailableView {
      Label("Can't show the artifact", systemImage: "exclamationmark.triangle")
    } description: {
      Text(problem)
    } actions: {
      Button("Try again", action: retry).glassButton(prominent: true)
    }
  }
}

@Observable
final class PageLoad {
  var shown = false
  var problem: String?
}

private struct ArtifactPage: View {
  let url: URL
  let client: VisorClient
  @State private var load = PageLoad()

  var body: some View {
    ArtifactWebView(url: url, client: client, load: load)
      .id(ObjectIdentifier(load))
      .opacity(load.shown ? 1 : 0)
      .overlay {
        if let problem = load.problem {
          ArtifactProblem(problem: problem) { load = PageLoad() }
        } else if !load.shown {
          LoadingRing()
        }
      }
      .ignoresSafeArea(edges: .bottom)
  }
}

// oxlint-disable-next-line visor/comments
// Loaded by address, not as a string, so the server's `sandbox` policy applies and the page runs on an opaque origin.
final class ArtifactPageDelegate: NSObject, WKNavigationDelegate, WKUIDelegate {
  let url: URL
  var client: VisorClient
  let load: PageLoad
  weak var inline: InlineArtifactPage?
  private let patience: Duration
  private let leaves: (URL) async -> Void
  private var opening: WKNavigation?
  private var sent: HTTPCookie?
  private var deadline: Task<Void, Never>?
  private(set) var committed = false
  private var reopened: ContinuousClock.Instant?

  private var server: Server { client.server }

  init(
    url: URL, client: VisorClient, load: PageLoad, patience: Duration = .seconds(60),
    leaves: @escaping (URL) async -> Void = SystemLinks.open
  ) {
    self.url = url
    self.client = client
    self.load = load
    self.patience = patience
    self.leaves = leaves
  }

  func makeWebView(
    _ build: (WKWebViewConfiguration) -> WKWebView = { ArtifactPageView(frame: .zero, configuration: $0) }
  ) -> WKWebView {
    let web = build(WKWebViewConfiguration(pagesIn: .nonPersistent()))

    web.navigationDelegate = self
    web.uiDelegate = self
    #if DEBUG
      web.isInspectable = true
    #endif

    open(in: web)

    return web
  }

  func open(in web: WKWebView) {
    let request = URLRequest(url: url)

    committed = false
    opening = nil
    sent = client.webCookie(for: url)
    deadline?.cancel()
    deadline = Task { [weak self, weak web, patience] in
      do { try await Task.sleep(for: patience) } catch { return }

      self?.ranOutOfTime(web)
    }

    if let sent {
      web.configuration.websiteDataStore.httpCookieStore.setCookie(sent) { [weak self] in
        self?.opening = web.load(request)
      }
    } else {
      opening = web.load(request)
    }
  }

  // oxlint-disable-next-line visor/comments -- WebKit reports nothing while its web content process hasn't started
  // WebKit reports nothing while its process hasn't started, and doesn't finish a page while one of its files hangs.
  private func ranOutOfTime(_ web: WKWebView?) {
    guard !load.shown, load.problem == nil else { return }

    if committed {
      load.shown = true
    } else {
      fail("The page took too long to load.")
      web?.stopLoading()
      forgetCookie(in: web)
    }
  }

  private func forgetCookie(in web: WKWebView?) {
    guard let sent else { return }

    self.sent = nil
    web?.configuration.websiteDataStore.httpCookieStore.delete(sent)
  }

  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
  ) async -> WKNavigationActionPolicy {
    guard let frame = action.targetFrame, frame.isMainFrame, let target = action.request.url else { return .allow }

    // oxlint-disable-next-line visor/comments -- WebKit asks about a jump within the page too, and its address has a fragment
    // The cookie left the store after the first load, so a page can't load itself again. Putting the cookie back for it
    // would let its script do that without end.
    if Self.sameDocument(target, url) {
      return committed && (action.navigationType == .reload || target.fragment == nil) ? .cancel : .allow
    }

    if inline?.opens(target) ?? (action.navigationType == .linkActivated) { await openOutside(target) }

    return .cancel
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let target = action.request.url, inline?.opens(target) ?? true { Task { await openOutside(target) } }

    return nil
  }

  // oxlint-disable-next-line visor/comments -- WKWebView cookie store drops cookies without SameSite
  // The session cookie carries no SameSite, so it leaves the store before the page can send it back.
  func webView(
    _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse
  ) async -> WKNavigationResponsePolicy {
    guard response.isForMainFrame else { return .allow }

    let cookies = webView.configuration.websiteDataStore.httpCookieStore

    for cookie in await cookies.allCookies() { await cookies.deleteCookie(cookie) }

    if let status = (response.response as? HTTPURLResponse)?.statusCode, !(200..<300).contains(status) {
      fail("Visor answered \(status) \(HTTPURLResponse.localizedString(forStatusCode: status)).")

      return .cancel
    }

    return .allow
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    committed = true
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    guard load.problem == nil, inline?.closesUnseen() != true else { return }

    load.shown = false

    if let reopened, .now - reopened < patience {
      fail("The page stopped working.")
    } else {
      reopened = .now
      open(in: webView)
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    load.shown = true
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
    failed(error)
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
  ) {
    if navigation === opening { forgetCookie(in: webView) }

    failed(error)
  }

  func webView(
    _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
  ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    ServerTrust.answer(challenge, authority: server.authority, for: Set(server.origin.host().map { [$0] } ?? []))
  }

  private func failed(_ error: any Error) {
    guard !load.shown, load.problem == nil, (error as? URLError)?.code != .cancelled else { return }

    fail(error.localizedDescription)
  }

  private func fail(_ problem: String) {
    load.problem = problem
    inline?.drop()
  }

  private static func sameDocument(_ target: URL, _ page: URL) -> Bool {
    var parts = URLComponents(url: target, resolvingAgainstBaseURL: false)

    parts?.fragment = nil

    return parts?.url == page
  }

  private func openOutside(_ target: URL) async {
    guard ["http", "https"].contains(target.scheme?.lowercased() ?? "") else { return }

    await leaves(target)
  }
}
