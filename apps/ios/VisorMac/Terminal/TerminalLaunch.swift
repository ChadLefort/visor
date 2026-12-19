import SwiftUI
import VisorKit

extension View {
  // oxlint-disable-next-line visor/comments -- launch arguments passed by the screenshot capture scripts
  /// `-openTerminal new` (the server's home shell), `-openTerminal rex` (the first Rex pane) or
  /// `-openTerminal sample` opens a terminal over the whole window at launch, so it can be captured.
  func terminalAtLaunch() -> some View {
    #if DEBUG
      modifier(TerminalAtLaunch())
    #else
      self
    #endif
  }
}

#if DEBUG
  private struct TerminalAtLaunch: ViewModifier {
    @Environment(AppModel.self) private var app
    @State private var model: TerminalPaneModel?

    func body(content: Content) -> some View {
      content
        .overlay {
          if let model {
            TerminalPane(model: model)
              .background { WindowBackdrop().ignoresSafeArea() }
          }
        }
        .task(id: app.client?.server.origin) { await open() }
    }

    private func open() async {
      guard model == nil, let asked = UserDefaults.standard.string(forKey: "openTerminal"), app.client != nil else {
        return
      }

      let source: TerminalSource? =
        switch asked {
        case "sample": .sample
        case "rex": await firstRexPane()
        default: .shell("home", on: nil)
        }

      model = source.map(TerminalPaneModel.init(source:))
    }

    private func firstRexPane() async -> TerminalSource? {
      guard let client = app.client, let rex = try? await RexConnection.sessions(client), rex.available,
        let session = rex.sessions.first, let block = session.focused
      else { return nil }

      return .rex(session: session.id, block: block, on: nil)
    }
  }
#endif
