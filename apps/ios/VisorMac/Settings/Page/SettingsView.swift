import SwiftUI
import VisorKit

extension AppModel {
  func showSettings() {
    Keyboard.shared.show(.all)
    if path.last != .settings { path.append(.settings) }
  }
}

struct SettingsView: View {
  private static let column: CGFloat = 1200
  private static let sides = Space.xxxl

  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings

  var body: some View {
    let store = settings.store
    let shown = settings.shown(in: settings.groups(app))
    let heading = SettingsHeading(title: shown?.title ?? SettingsModel.account, notice: notice)

    detail(shown)
      .environment(\.settingsHeading, heading)
      .environment(\.pageColumnSpec, PageColumnSpec(width: Self.column, side: Self.sides))
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .tint(Palette.accent)
      .pageTitle("Settings")
      .task(id: app.group.link?.linked == true) {
        if app.group.link?.linked == true { await app.group.backends.watch() }
      }
      .task { await settings.pages(app).load() }
      .alert(
        "Couldn't save",
        isPresented: Binding(get: { store.failure != nil }, set: { if !$0 { store.failure = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(store.failure ?? "")
      }
  }

  @ViewBuilder
  private func detail(_ row: SettingsRow?) -> some View {
    if let row {
      row.destination().id(row.id)
    } else {
      ContentUnavailableView("Pick a setting", systemImage: "gearshape")
    }
  }

  private var notice: String? {
    let store = settings.store

    if let problem = store.problem, store.snapshot == nil { return "Can't read Visor's settings: \(problem)" }

    return store.restartRequired ? "Restart Visor's backend to apply saved changes." : nil
  }
}
