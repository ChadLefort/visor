import TerminalCore
import VisorKit

extension TerminalPalette {
  /// A theme's terminal colors: its own, and for a theme the owner made, the rest built from its
  /// palette the way the web app's `terminalPalette` builds them.
  static func visor(_ theme: VisorTheme) -> TerminalPalette {
    let fallback: [String: String] = [
      "background": "panel", "foreground": "text", "cursor": "accent", "selectionBackground": "border",
      "black": "panel", "red": "red", "green": "green", "yellow": "yellow", "blue": "blue", "magenta": "purple",
      "cyan": "cyan", "white": "muted", "brightBlack": "dim", "brightRed": "red", "brightGreen": "green",
      "brightYellow": "yellow", "brightBlue": "blue", "brightMagenta": "purple", "brightCyan": "cyan",
      "brightWhite": "text",
    ]
    let color = { (key: String, otherwise: TerminalColor) -> TerminalColor in
      (theme.terminal?[key] ?? fallback[key].flatMap { theme.palette[$0] }).flatMap(TerminalColor.init(hex:))
        ?? otherwise
    }
    let names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"]
    let light = TerminalColor(red: 0xEC, green: 0xEE, blue: 0xF2)
    let dark = TerminalColor(red: 0x28, green: 0x2C, blue: 0x34)

    return TerminalPalette(
      foreground: color("foreground", light),
      background: color("background", dark),
      cursor: color("cursor", light),
      ansi: (names + names.map { "bright" + $0.prefix(1).uppercased() + $0.dropFirst() }).map { color($0, light) }
    )
  }

  /// What the selection draws under, from the same theme.
  static func selection(_ theme: VisorTheme) -> TerminalColor {
    (theme.terminal?["selectionBackground"] ?? theme.palette["border"]).flatMap(TerminalColor.init(hex:))
      ?? TerminalColor(red: 0x3A, green: 0x40, blue: 0x4A)
  }
}
