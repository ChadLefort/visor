import SwiftUI
import VisorKit

extension View {
  func setupGate() -> some View {
    modifier(SetupGate())
  }
}

struct RerunSetup {
  fileprivate let start: @MainActor () async -> Void

  func callAsFunction() async { await start() }
}

extension EnvironmentValues {
  @Entry var rerunSetup: RerunSetup?
}

private struct SetupGate: ViewModifier {
  @Environment(AppModel.self) private var app
  @State private var snapshot: SettingsSnapshot?
  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -openSetup is passed by the screenshot capture tooling
    /// For screenshots: `-openSetup YES` shows the flow without marking anything on the server.
    @State private var preview = UserDefaults.standard.bool(forKey: "openSetup")
  #endif

  func body(content: Content) -> some View {
    Group {
      if let snapshot, shown(snapshot) {
        SetupFlow(snapshot: snapshot) { finished in
          self.snapshot = finished

          #if DEBUG
            preview = false
          #endif
        }
        .transition(.opacity)
      } else {
        content
      }
    }
    .animation(.smooth(duration: 0.3), value: snapshot.map(shown))
    .environment(\.rerunSetup, RerunSetup { await rerun() })
    .task(id: app.server?.origin) { snapshot = try? await app.client?.settings() }
  }

  private func shown(_ snapshot: SettingsSnapshot) -> Bool {
    #if DEBUG
      if preview { return true }
    #endif

    return SetupProgress.unfinished(snapshot)
  }

  private func rerun() async {
    await app.attempt("Couldn't start setup again") { client in
      snapshot = try await client.markSetup(done: false, in: try await client.settings())
    }
  }
}
