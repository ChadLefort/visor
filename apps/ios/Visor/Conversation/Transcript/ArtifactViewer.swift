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

struct ArtifactCard: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.openArtifact) private var openArtifact
  let saved: SavedArtifact

  var body: some View {
    let artifact = model.snapshot?.artifacts?.first { $0.id == saved.id }

    Button {
      // oxlint-disable-next-line visor/comments
      // A composer still focused under the sheet takes the viewer's first tap, so its More menu wouldn't open.
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
      openArtifact?.open(saved.id)
    } label: {
      HStack(spacing: 12) {
        Image(systemName: artifact?.kind.symbol ?? "doc")
          .font(.title3)
          .foregroundStyle(artifact == nil ? Palette.dim : Palette.accent)
          .frame(width: 40, height: 40)
          .background(Palette.panelLight, in: .rect(cornerRadius: 10))

        VStack(alignment: .leading, spacing: 2) {
          Text(saved.title).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
          Text(detail(artifact)).font(.footnote).foregroundStyle(Palette.muted)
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
    .accessibilityLabel(artifact == nil ? "\(saved.title), deleted" : "Open \(saved.title)")
  }

  private func detail(_ artifact: ArtifactSummary?) -> String {
    guard let artifact else { return "Deleted" }

    return saved.version > 1 ? "\(artifact.kindLabel) · version \(saved.version)" : artifact.kindLabel
  }
}

nonisolated struct OpenArtifact: Equatable {
  let conversation: String
  let open: @MainActor @Sendable (String) -> Void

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
  let id: String
}

private struct ArtifactPresenter: ViewModifier {
  @Environment(ConversationModel.self) private var model
  @State private var opened: OpenedArtifact?

  func body(content: Content) -> some View {
    content
      .environment(\.openArtifact, OpenArtifact(conversation: model.key) { opened = OpenedArtifact(id: $0) })
      .sheet(item: $opened) { ArtifactViewer(id: $0.id).environment(model) }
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
          .font(.title3)
          .foregroundStyle(destination == nil ? Palette.dim : Palette.accent)
          .frame(width: 40, height: 40)
          .background(Palette.panelLight, in: .rect(cornerRadius: 10))

        VStack(alignment: .leading, spacing: 2) {
          Text(artifact.title).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
          Text("claude.ai").font(.footnote).foregroundStyle(Palette.muted)
        }

        Spacer(minLength: 0)

        Image(systemName: "arrow.up.right")
          .font(.footnote.weight(.semibold))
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
  @Environment(\.dismiss) private var dismiss
  let id: String
  @State private var version: Int?
  @State private var deleting = false

  var body: some View {
    let artifact = model.snapshot?.artifacts?.first { $0.id == id }

    NavigationStack {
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
      .screenBackground()
      .navigationTitle(artifact?.title ?? "Artifact")
      .navigationSubtitle(artifact.map(subtitle) ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbarBackground(Palette.bg, for: .navigationBar)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          Button("Close", systemImage: "xmark") { dismiss() }
        }

        if let artifact {
          ToolbarItem(placement: .topBarTrailing) { menu(artifact) }
        }
      }
    }
    .tint(Palette.accent)
    .environment(\.mediaClient, .resolved(model.client))
  }

  private func subtitle(_ artifact: ArtifactSummary) -> String {
    [artifact.kindLabel, version.map { "version \($0)" } ?? artifact.updated?.ago].compactMap { $0 }
      .joined(separator: " · ")
  }

  private func menu(_ artifact: ArtifactSummary) -> some View {
    Menu("More", systemImage: "ellipsis") {
      if artifact.versions.count > 1 {
        Picker("Version", selection: $version) {
          ForEach(Array(artifact.versions.enumerated()), id: \.element) { index, item in
            Text(index == 0 ? "Version \(item) (latest)" : "Version \(item)").tag(index == 0 ? nil : Optional(item))
          }
        }
      }

      Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
    }
    .confirmationDialog("Delete “\(artifact.title)”?", isPresented: $deleting, titleVisibility: .visible) {
      Button("Delete", role: .destructive) {
        model.perform("Couldn't delete the artifact") { [key = model.key, id] in try await $0.deleteArtifact(key, id) }
        dismiss()
      }
    } message: {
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
      } else if let problem = text.problem {
        ContentUnavailableView(
          "Can't show the artifact", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else {
        ProgressView()
      }
    }
    .task { await text.load(client) { String(decoding: try await $0.download(path), as: UTF8.self) } }
  }
}

@Observable
private final class PageLoad {
  var shown = false
  var problem: String?
}

private struct ArtifactPage: View {
  let url: URL
  let client: VisorClient
  @State private var load = PageLoad()

  var body: some View {
    ArtifactWebView(url: url, client: client, load: load)
      .opacity(load.shown ? 1 : 0)
      .overlay {
        if let problem = load.problem {
          ContentUnavailableView(
            "Can't show the artifact", systemImage: "exclamationmark.triangle", description: Text(problem))
        } else if !load.shown {
          ProgressView()
        }
      }
      .ignoresSafeArea(edges: .bottom)
  }
}

// oxlint-disable-next-line visor/comments
// Loaded by address, not as a string, so the server's `sandbox` policy applies and the page runs on an opaque origin.
private struct ArtifactWebView: UIViewRepresentable {
  let url: URL
  let client: VisorClient
  let load: PageLoad

  final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
    let url: URL
    let server: Server
    let load: PageLoad

    init(url: URL, server: Server, load: PageLoad) {
      self.url = url
      self.server = server
      self.load = load
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
      guard let frame = action.targetFrame, frame.isMainFrame, let target = action.request.url else { return .allow }

      if Self.sameDocument(target, url) { return .allow }

      if action.navigationType == .linkActivated { await Self.openOutside(target) }

      return .cancel
    }

    func webView(
      _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
      for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
      if let target = action.request.url { Task { await Self.openOutside(target) } }

      return nil
    }

    // oxlint-disable-next-line visor/comments
    // The session cookie carries no SameSite, so it leaves the store before the page can send it back.
    func webView(
      _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
      guard response.isForMainFrame else { return .allow }

      let cookies = webView.configuration.websiteDataStore.httpCookieStore

      for cookie in await cookies.allCookies() { await cookies.deleteCookie(cookie) }

      if let status = (response.response as? HTTPURLResponse)?.statusCode, !(200..<300).contains(status) {
        load.problem = "Visor answered \(status) \(HTTPURLResponse.localizedString(forStatusCode: status))."

        return .cancel
      }

      return .allow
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
      failed(error)
    }

    func webView(
      _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
      ServerTrust.answer(challenge, authority: server.authority, for: Set(server.origin.host().map { [$0] } ?? []))
    }

    private func failed(_ error: any Error) {
      guard !load.shown, load.problem == nil, (error as? URLError)?.code != .cancelled else { return }

      load.problem = error.localizedDescription
    }

    private static func sameDocument(_ target: URL, _ page: URL) -> Bool {
      var parts = URLComponents(url: target, resolvingAgainstBaseURL: false)

      parts?.fragment = nil

      return parts?.url == page
    }

    @MainActor private static func openOutside(_ target: URL) async {
      guard ["http", "https"].contains(target.scheme?.lowercased() ?? "") else { return }

      await UIApplication.shared.open(target)
    }
  }

  func makeCoordinator() -> Coordinator { Coordinator(url: url, server: client.server, load: load) }

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = .nonPersistent()

    let web = WKWebView(frame: .zero, configuration: configuration)

    web.navigationDelegate = context.coordinator
    web.uiDelegate = context.coordinator
    #if DEBUG
      web.isInspectable = true
    #endif

    let request = URLRequest(url: url)

    if let cookie = client.webCookie(for: url) {
      configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
    } else {
      web.load(request)
    }

    return web
  }

  func updateUIView(_ web: WKWebView, context: Context) {}
}
