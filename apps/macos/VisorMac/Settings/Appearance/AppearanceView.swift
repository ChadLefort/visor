import SwiftUI
import VisorKit

struct AppearanceView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @AppStorage(ThemeSettings.override) private var override = ""
  @AppStorage(ThemeSettings.iconFollowsTheme) private var iconFollows = ThemeSettings.defaultIconFollowsTheme
  @State private var draft: ThemeDraft?
  @State private var saving = false
  @State private var deleting: VisorTheme?

  var body: some View {
    let current = Appearance.resolve(app.dashboard).theme(light: ThemeStore.shared.systemLight)
    let custom = app.dashboard?.appearance?.custom ?? []

    SettingsList {
      ThemeGrid {
        if draft == nil {
          HStack(spacing: Space.xs) {
            if custom.count < ThemeEditorRules.server.maxThemes {
              Button("New theme from \(current.name)") { draft = ThemeDraft(copying: current) }
            }

            if custom.contains(where: { $0.id == current.id }) {
              Button("Edit") { draft = ThemeDraft(editing: current) }
              Button("Delete…", role: .destructive) { deleting = current }
            }
          }
          .buttonStyle(BoardButtonStyle())
          .disabled(app.client == nil || saving)
        }
      }
      .disabled(draft != nil)

      if let shown = draft {
        // oxlint-disable-next-line visor/comments -- SwiftUI's own unwrapping binding crashes here
        // The fields read their binding once more after the draft is gone.
        ThemeEditor(draft: Binding(get: { draft ?? shown }, set: { draft = $0 }), saving: saving, save: save) {
          draft = nil
        }
      }

      Section {
        Toggle("App icon matches the theme", isOn: $iconFollows)
      } footer: {
        Text("With Auto, Visor keeps its own icon.")
      }

      WindowLookSection { WindowWidthRows() }
      BackgroundSection(store: store)
      SidebarDensitySection(store: store)
      ConversationLookSection(store: store)
    }
    .onChange(of: draft) { wear($1) }
    .onChange(of: iconFollows) { Appearance.updateIcon(ThemeStore.shared.choice) }
    .onChange(of: ThemeStore.shared.theme) { if draft != nil { wear(draft) } }
    .onDisappear { if draft != nil { wear(nil) } }
    .confirmationDialog(
      "Delete \(deleting?.name ?? "")?", isPresented: $deleting.shown(), titleVisibility: .visible, presenting: deleting
    ) { theme in
      Button("Delete theme", role: .destructive) { remove(theme) }
    } message: { _ in
      Text("Every device goes back to Auto if it was using it.")
    }
  }

  private func wear(_ draft: ThemeDraft?) {
    if let draft {
      _ = ThemeStore.shared.apply(.picked(draft.theme))
    } else {
      Appearance.update(app.dashboard)
      Appearance.updateIcon(ThemeStore.shared.choice)
    }
  }

  private func save() {
    guard let theme = draft?.theme else { return }

    let everywhere = override.isEmpty

    change("Couldn't save \(theme.name)") {
      try await $0.saveTheme(theme, everywhere: everywhere)
    } then: {
      if !everywhere { override = theme.id }
      draft = nil
    }
  }

  private func remove(_ theme: VisorTheme) {
    change("Couldn't delete \(theme.name)") {
      try await $0.removeTheme(theme.id)
    } then: {
      if override == theme.id { override = "" }
    }
  }

  private func change(
    _ failure: String, _ action: @escaping (VisorClient) async throws -> Void, then: @escaping () -> Void
  ) {
    saving = true

    Task {
      if await app.attempt(failure, action) != nil {
        await app.live.refresh()
        then()
      }

      saving = false
    }
  }
}
