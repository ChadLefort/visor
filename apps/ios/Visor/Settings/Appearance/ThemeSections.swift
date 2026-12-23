import SwiftUI
import VisorKit

struct ThemeSections: View {
  @Environment(AppModel.self) private var app
  @AppStorage(ThemeSettings.override) private var override = ""

  var body: some View {
    Section {
      choice(nil, title: "Match Visor", detail: app.dashboard?.theme.name ?? "One Dark")
    }
    .listRowBackground(Palette.panel)

    Section("Themes") {
      ForEach(Appearance.choices(app.dashboard)) { theme in
        choice(theme, title: theme.name, detail: theme.light ? "Light" : "Dark")
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func choice(_ theme: VisorTheme?, title: String, detail: String) -> some View {
    Button {
      override = theme?.id ?? ""
    } label: {
      HStack(spacing: 12) {
        Swatch(theme: theme ?? app.dashboard?.theme ?? .oneDark)

        VStack(alignment: .leading, spacing: 1) {
          Text(title).foregroundStyle(Palette.text)
          Text(detail).font(.footnote).foregroundStyle(Palette.muted)
        }

        Spacer()

        if override == (theme?.id ?? "") { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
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
