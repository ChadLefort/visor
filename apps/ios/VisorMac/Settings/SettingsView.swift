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
  @State private var width: CGFloat = 0

  var body: some View {
    let store = settings.store
    let shown = settings.shown(in: settings.groups(app))

    detail(shown)
      // oxlint-disable-next-line visor/comments -- SwiftUI scroll views take safe area padding as content inset
      // The pane's own scroll view takes this as room inside it, so its scroller stays at the window's edge.
      .safeAreaPadding(.horizontal, max(Self.sides, (width - Self.column) / 2))
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .safeAreaBar(edge: .top, spacing: 0) {
        VStack(alignment: .leading, spacing: Space.sm) {
          heading(shown?.title ?? SettingsModel.account)
          notice
        }
      }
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

  private func heading(_ title: String) -> some View {
    Text(title)
      .font(.system(size: 28, weight: .semibold))
      .foregroundStyle(Palette.text)
      .accessibilityAddTraits(.isHeader)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, max(Self.sides, (width - Self.column) / 2))
  }

  @ViewBuilder
  private var notice: some View {
    let store = settings.store

    if let problem = store.read.problem, store.read.value == nil {
      banner("Can't read Visor's settings: \(problem)")
    } else if store.restartRequired {
      banner("Restart Visor's backend to apply saved changes.")
    }
  }

  private func banner(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 12))
      .foregroundStyle(Palette.muted)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.panelPadding)
      .padding(.vertical, Space.sm)
      .background(Palette.yellow.opacity(0.08), in: .rect(cornerRadius: Space.rowRadius))
      .frame(maxWidth: Self.column - 2 * Self.sides)
      .padding(.horizontal, Self.sides)
  }
}
