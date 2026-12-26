import SwiftUI
import VisorKit

struct ThemeGrid<Actions: View>: View {
  @Environment(AppModel.self) private var app
  @AppStorage(ThemeSettings.override) private var override = ""
  @ViewBuilder let actions: Actions

  var body: some View {
    Section {
      LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: Space.sm)], spacing: Space.sm) {
        card(id: "", title: "Match Visor", choice: app.dashboard?.theme ?? .auto)
        card(.auto, hint: "Follows macOS")

        ForEach(Appearance.choices(app.dashboard)) { theme in
          card(.picked(theme))
        }
      }
      .padding(.vertical, Space.xs)

      actions
    } header: {
      Text("Theme")
    } footer: {
      Text("Match Visor follows Visor's theme on every device; any other is for this Mac only.")
    }
    .settingsSpan()
    .onChange(of: override) { Appearance.update(app.dashboard) }
  }

  private func card(_ choice: ThemeChoice, hint: String? = nil) -> some View {
    card(id: choice.id, title: choice.name, hint: hint, choice: choice)
  }

  private func card(id: String, title: String, hint: String? = nil, choice: ThemeChoice) -> some View {
    let chosen = override == id
    let shape = RoundedRectangle(cornerRadius: Space.rowRadius, style: .continuous)

    return Button {
      override = id
    } label: {
      VStack(alignment: .leading, spacing: Space.xs) {
        ThemeChoiceSwatch(choice: choice) { ThemeSwatch(theme: $0) }

        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Text(title).font(.system(size: 13)).foregroundStyle(Palette.text)
          if let hint { Text(hint).font(.system(size: 11)).foregroundStyle(Palette.muted) }
        }
        .lineLimit(1)
        .padding(.horizontal, 2)
      }
      .padding(Space.xs)
      .background(Palette.text.opacity(0.03), in: shape)
      .overlay { shape.strokeBorder(chosen ? Palette.accent : Palette.text.opacity(0.06), lineWidth: chosen ? 2 : 1) }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .help(title)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }
}

private struct ThemeSwatch: View {
  private static let dots = ["accent", "blue", "green", "yellow", "red", "purple"]

  let theme: VisorTheme

  var body: some View {
    GeometryReader { space in
      HStack(spacing: 6) {
        RoundedRectangle(cornerRadius: 4).fill(color("sidebar")).frame(width: space.size.width * 0.22)
        panel
      }
    }
    .padding(6)
    .frame(height: 64)
    .background(color("bg"), in: .rect(cornerRadius: 6))
    .accessibilityHidden(true)
  }

  private var panel: some View {

    VStack(alignment: .leading, spacing: 5) {
      line("text", width: 0.8)
      line("muted", width: 0.5)
      Spacer(minLength: 0)

      HStack(spacing: 4) {
        ForEach(Self.dots, id: \.self) { Circle().fill(color($0)).frame(width: 9, height: 9) }
      }
    }
    .padding(6)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(color("panel"), in: .rect(cornerRadius: 4))
    .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(color("border")) }
  }

  private func line(_ key: String, width: CGFloat) -> some View {
    GeometryReader { space in
      Capsule().fill(color(key)).frame(width: space.size.width * width, height: 4)
    }
    .frame(height: 4)
  }

  private func color(_ key: String) -> Color { theme.palette[key].flatMap(Color.init(hexString:)) ?? .gray }
}
