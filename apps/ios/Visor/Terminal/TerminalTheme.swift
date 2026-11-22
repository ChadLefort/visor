import TerminalCore
import VisorKit

extension TerminalPalette {
  static func visor(_ theme: VisorTheme) -> TerminalPalette {
    let colors = theme.terminalColors
    let names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"]

    return TerminalPalette(
      foreground: color(colors["foreground"]),
      background: color(colors["background"]),
      cursor: color(colors["cursor"]),
      ansi: (names + names.map { "bright" + $0.prefix(1).uppercased() + $0.dropFirst() }).map { color(colors[$0]) }
    )
  }

  /// What the selection draws under, from the same theme.
  static func selection(_ theme: VisorTheme) -> TerminalColor { color(theme.terminalColors["selectionBackground"]) }

  // The contract has every key, so only a color that isn't #rrggbb falls back.
  private static func color(_ hex: String?) -> TerminalColor {
    let rgb = hex.flatMap(RGB.init(hex:))

    return TerminalColor(red: rgb?.red ?? 0, green: rgb?.green ?? 0, blue: rgb?.blue ?? 0)
  }
}
