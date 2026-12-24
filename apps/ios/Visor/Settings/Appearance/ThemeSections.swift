import SwiftUI
import VisorKit

struct ThemeSections: View {
  @Environment(AppModel.self) private var app
  @AppStorage(ThemeSettings.override) private var override = ""

  var body: some View {
    let visor = app.dashboard?.theme ?? .auto

    Section {
      row(id: "", title: "Match Visor", detail: visor.name, choice: visor)
    }
    .listRowBackground(Palette.panel)

    Section("Themes") {
      row(id: ThemeChoice.auto.id, title: ThemeChoice.auto.name, detail: "Follows iOS", choice: .auto)

      ForEach(Appearance.choices(app.dashboard)) { theme in
        row(id: theme.id, title: theme.name, detail: theme.light ? "Light" : "Dark", choice: .picked(theme))
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func row(id: String, title: String, detail: String, choice: ThemeChoice) -> some View {
    Button {
      override = id
    } label: {
      HStack(spacing: 12) {
        ThemeChoiceSwatch(choice: choice) { Swatch(theme: $0) }

        VStack(alignment: .leading, spacing: 1) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.footnote).foregroundStyle(Palette.muted)
        }

        Spacer()

        if override == id { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
      }
      .contentShape(.rect)
    }
  }
}

struct Swatch: View {
  let theme: VisorTheme

  var body: some View {
    let color = { (key: String) in theme.palette[key].flatMap(Color.init(hexString:)) ?? .gray }

    HStack(spacing: 3) {
      Circle().fill(color("accent")).frame(width: 9, height: 9)
      Circle().fill(color("text")).frame(width: 9, height: 9)
    }
    .frame(width: 40, height: 28)
    .background(color("panel"), in: .rect(cornerRadius: 7))
    .overlay(RoundedRectangle(cornerRadius: 7).stroke(color("border")))
  }
}
