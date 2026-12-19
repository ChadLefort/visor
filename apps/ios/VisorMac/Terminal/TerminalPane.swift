import SwiftUI
import TerminalCore
import VisorKit

@Observable
final class TerminalPaneModel {
  enum Activity: Equatable {
    case starting, live, reconnecting, ended
    case failed(String)
  }

  let source: TerminalSource
  private(set) var session: TerminalSession?
  private var failure: String?

  init(source: TerminalSource) {
    self.source = source
  }

  var title: String {
    if let title = session?.title, !title.isEmpty { return title }

    return switch source {
    case .shell(let id, _): id == "home" ? "Home" : "Terminal"
    case .rex: "Rex pane"
    #if DEBUG
      case .sample: "Sample"
    #endif
    }
  }

  var subtitle: String? { session?.directory }

  var activity: Activity {
    if let failure { return .failed(failure) }

    return switch session?.status {
    case nil, .connecting: .starting
    case .live: .live
    case .reconnecting: .reconnecting
    case .ended: .ended
    case .failed(let message): .failed(message)
    }
  }

  func open(_ app: AppModel) async {
    guard session == nil else { return }

    do {
      let client = try await app.paneClient(source.member)
      let session = try TerminalSession(transport: transport(client), theme: ThemeStore.shared.theme)

      try Task.checkCancellation()
      session.start()
      self.session = session
    } catch is CancellationError {
      return
    } catch {
      failure = source.member.map { LinkedGroup.problem(error, instance: $0) } ?? error.localizedDescription
    }
  }

  func close() {
    session?.stop()
  }

  private func transport(_ client: VisorClient) -> any TerminalTransport {
    switch source {
    case .shell(let id, _): ShellConnection(client: client, id: id)
    case .rex(let session, let block, _): RexConnection(client: client, session: session, block: block)
    #if DEBUG
      case .sample: SampleTransport()
    #endif
    }
  }
}

struct TerminalPane: View {
  let model: TerminalPaneModel
  var active = true
  @Environment(AppModel.self) private var app
  @AppStorage(TerminalSettings.fontSize) private var fontSize = TerminalSettings.defaultFontSize

  var body: some View {
    Group {
      if let session = model.session {
        TerminalSurface(session: session, fontSize: $fontSize, active: active)
          .padding(.horizontal, 10)
          .padding(.vertical, 8)
          .background { TerminalBackdrop(palette: session.palette) }
          .overlay(alignment: .bottom) { TerminalNotice(model: model, session: session) }
      } else if case .failed(let message) = model.activity {
        ContentUnavailableView("The terminal didn't start", systemImage: "apple.terminal", description: Text(message))
      } else {
        LoadingRing()
      }
    }
    .task { await model.open(app) }
    .onDisappear { model.close() }
    .onChange(of: ThemeStore.shared.theme) { _, theme in model.session?.apply(theme) }
  }
}

// oxlint-disable-next-line visor/comments -- the canvas draws no background, so the window's opacity shows through
/// The canvas leaves its default background to this, so it follows the window's opacity like every other layer.
private struct TerminalBackdrop: View {
  let palette: TerminalPalette

  var body: some View {
    Color.clear.windowSurface(Color(nsColor: palette.background.platformColor), in: Rectangle())
  }
}

private struct TerminalNotice: View {
  let model: TerminalPaneModel
  let session: TerminalSession

  var body: some View {
    if let text {
      Text(text)
        .font(.system(size: 12))
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .controlGlass(in: Capsule())
        .padding(12)
    }
  }

  private var text: String? {
    switch model.activity {
    case .reconnecting: session.dropped.map { "Reconnecting: \($0)" } ?? "Reconnecting"
    case .ended: model.source.isRex ? "The pane closed" : "The shell ended"
    case .failed(let message): message
    case .starting, .live: session.problem
    }
  }
}

extension TerminalSource {
  fileprivate var isRex: Bool {
    if case .rex = self { return true }

    return false
  }
}

private struct TerminalSurface: NSViewRepresentable {
  let session: TerminalSession
  @Binding var fontSize: Double
  let active: Bool

  func makeNSView(context: Context) -> TerminalCanvas {
    let canvas = TerminalCanvas()

    canvas.fontSize = fontSize
    canvas.selectionColor = session.selection
    canvas.fixedGrid = session.transport.mirrored
    canvas.send = { [weak session] in session?.send($0) }
    canvas.paste = { [weak session] in session?.paste($0) }
    canvas.onResize = { [weak session] in session?.resized(columns: $0, rows: $1) }
    canvas.onFontSize = { size in fontSize = Double(size) }
    session.canvas = canvas

    return canvas
  }

  func updateNSView(_ canvas: TerminalCanvas, context: Context) {
    canvas.fontSize = CGFloat(fontSize)
    canvas.selectionColor = session.selection
    canvas.acceptsInput = session.status != .ended

    // oxlint-disable-next-line visor/comments -- an NSView has no window yet when SwiftUI first updates it
    // A new canvas isn't in its window yet, so it takes the keys once it is.
    if active { Task { canvas.focus() } }
  }
}
