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
  @Environment(\.windowVisibility) private var window
  @Environment(SettingsModel.self) private var settings
  // oxlint-disable-next-line visor/comments -- SwiftUI builds a page's whole view graph again each time it's shown anew
  /// The pages shown last, newest last, which stay built behind the shown one so going back to one is instant.
  @State private var kept: [String] = []

  var body: some View {
    let store = settings.store
    let groups = settings.groups(app)
    let shown = settings.shown(in: groups)

    detail(shown, rows: groups.flatMap(\.rows))
      .environment(\.pageColumnSpec, PageColumnSpec(width: Self.column, side: Self.sides))
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .scrollEdgeEffectStyle(.soft, for: .top)
      .tint(Palette.accent)
      .pageTitle("Settings")
      .task(id: app.group.link?.linked == true) {
        if app.group.link?.linked == true { await app.group.backends.watch(seen: window.seen) }
      }
      .task { await settings.pages(app).load() }
      .task { await app.queries[SettingsService.file].watch(seen: window.seen) }
      .onChange(of: shown?.id, initial: true) { _, id in
        if let id { kept = Array((kept.filter { $0 != id } + [id]).suffix(3)) }
      }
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
  private func detail(_ shown: SettingsRow?, rows: [SettingsRow]) -> some View {
    if let shown {
      ZStack {
        ForEach(kept.contains(shown.id) ? kept : kept + [shown.id], id: \.self) { id in
          if let row = rows.first(where: { $0.id == id }) {
            let top = row.id == shown.id

            row.destination()
              .environment(\.settingsHeading, SettingsHeading(title: row.title, notice: notice))
              .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity)
              .opacity(top ? 1 : 0)
              .allowsHitTesting(top)
              .disabled(!top)
              .accessibilityHidden(!top)
              .environment(\.vimCovered, !top)
              .modifier(PageSeen(shown: top))
          }
        }
      }
    } else {
      ContentUnavailableView("Pick a setting", systemImage: "gearshape")
    }
  }

  private var notice: String? {
    let store = settings.store

    if let problem = store.problem, store.snapshot == nil { return "Can't read Visor's settings: \(problem)" }

    if let broken = app.queries[SettingsService.file].value?.notice { return broken }

    return store.restartRequired ? "Restart Visor's backend to apply saved changes." : nil
  }
}
