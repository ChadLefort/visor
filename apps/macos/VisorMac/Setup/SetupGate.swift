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
  @Entry var setupFinished = false
}

private struct SetupGate: ViewModifier {
  @Environment(AppModel.self) private var app
  @State private var snapshot: SettingsSnapshot?

  func body(content: Content) -> some View {
    Group {
      if let snapshot, shown(snapshot) {
        SetupFlow(snapshot: snapshot) { finished in
          self.snapshot = finished
        }
        .transition(.opacity)
      } else {
        content
      }
    }
    .animation(.smooth(duration: 0.3), value: snapshot.map(shown))
    .environment(\.rerunSetup, RerunSetup { await rerun() })
    .environment(\.setupFinished, snapshot.map { !shown($0) } ?? false)
    .task(id: app.server?.origin) { snapshot = try? await app.queries.fetch(SettingsService.snapshot) }
  }

  private func shown(_ snapshot: SettingsSnapshot) -> Bool { SetupProgress.unfinished(snapshot) }

  private func rerun() async {
    if let marked = await app.attempt("Couldn't start setup again", SetupService.mark(done: false)) {
      snapshot = marked
    }
  }
}
