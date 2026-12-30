import SwiftUI
import VisorKit

extension View {
  func savesStaged(_ store: SettingsStore) -> some View { modifier(StagedSaveBar(store: store)) }
}

private struct StagedSaveBar: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let store: SettingsStore

  func body(content: Content) -> some View {
    content.safeAreaInset(edge: .bottom, spacing: 0) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
          .padding(.bottom, Space.md)
          .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
  }
}

struct RetentionRow: View {
  let title: String
  let about: String
  let key: SettingKey
  let store: SettingsStore

  var body: some View {
    LabeledContent {
      NumberStepper(
        title,
        value: Binding(
          get: { store.value(key)?.integer ?? 0 },
          set: { store.stage(key, .number(Double($0))) }
        ), unit: "days")
    } label: {
      Text(title)
      Text(about)
    }
  }
}
