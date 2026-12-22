import Foundation

// oxlint-disable-next-line visor/comments -- Chromium's developer tools take their look from CSS variables
/// Chromium's developer tools are a web page that reads its colors and fonts from custom properties on its root.
public struct DevToolsLook: Sendable {
  private static let family = "Visor Mono"
  private static let codeSize = 12
  private static let surfaces: [(key: String, names: [String])] = [
    ("bg", ["surface", "cdt-base-container", "base-container"]),
    ("sidebar", ["surface1"]),
    (
      "panel",
      [
        "cdt-base", "base", "base-container-elevated", "header-container", "neutral-container", "omnibox-container",
        "surface2", "surface3",
      ]
    ),
    ("panelLight", ["surface4", "surface5", "surface-variant", "state-header-hover"]),
    ("text", ["on-surface", "on-base", "on-tonal-container", "state-on-header-hover"]),
    ("muted", ["on-surface-subtle", "on-surface-secondary"]),
    ("dim", ["on-surface-light", "on-surface-light-graphics", "token-subtle"]),
    ("borderSubtle", ["divider", "divider-on-tonal-container", "on-base-divider"]),
    ("border", ["divider-prominent", "outline", "tonal-outline", "neutral-outline"]),
    ("accent", ["primary", "primary-bright", "on-surface-primary", "state-focus-ring", "state-text-highlight"]),
    ("red", ["error", "error-bright", "error-outline"]),
    ("green", ["green", "green-bright"]),
    ("yellow", ["yellow", "yellow-bright"]),
    ("orange", ["orange", "orange-bright"]),
    ("cyan", ["cyan", "cyan-bright"]),
    ("purple", ["purple", "purple-bright"]),
    ("blue", ["blue", "blue-bright"]),
  ]

  private let theme: VisorTheme
  private let font: Data

  public init(theme: VisorTheme, font: Data) {
    self.theme = theme
    self.font = font
  }

  var css: String {
    let surfaces = Self.surfaces.flatMap { key, names in
      names.compactMap { name in theme.hex(key).map { (name, $0) } }
    }
    let tokens = theme.codeTokens.sorted { $0.key < $1.key }.map { ("token-\($0.key)", $0.value) }
    let accent = theme.hex("accent") ?? theme.onAccent
    let mixed = [
      ("on-primary", theme.onAccent),
      ("state-on-text-highlight", theme.onAccent),
      ("tonal-container", "color-mix(in srgb, \(accent) 22%, \(theme.hex("panel") ?? accent))"),
    ]
    let colors = (surfaces + mixed + tokens).map { "--sys-color-\($0.0): \($0.1) !important;" }
    let fonts = ["monospace", "source-code"].flatMap {
      [
        "--\($0)-font-family: '\(Self.family)', monospace !important;",
        "--\($0)-font-size: \(Self.codeSize)px !important;",
      ]
    }

    return """
      @font-face { font-family: '\(Self.family)'; font-weight: 100 800; \
      src: url(data:font/woff2;base64,\(font.base64EncodedString())) format('woff2'); }
      :root { \((colors + fonts).joined(separator: " ")) }
      """
  }

  public var scheme: String { theme.scheme }

  public func script() throws -> String {
    let css = String(decoding: try JSONEncoder().encode(css), as: UTF8.self)

    return """
      (() => {
        if (!window.visorCode) {
          const attach = Element.prototype.attachShadow;
          Element.prototype.attachShadow = function (options) {
            const root = attach.call(this, options);
            if (this.localName === 'devtools-text-editor') {
              const style = document.createElement('style');
              style.textContent = ':host { color: var(--sys-color-token-text); }';
              root.append(style);
            }
            return root;
          };
          window.visorCode = true;
        }
        const dress = () => {
          const root = document.documentElement;
          if (!root) return false;
          const style = document.getElementById('visor-look') ?? document.createElement('style');
          style.id = 'visor-look';
          style.textContent = \(css);
          if (!style.isConnected) root.append(style);
          return true;
        };
        if (!dress()) {
          new MutationObserver((_, watch) => { if (dress()) watch.disconnect(); }).observe(document, { childList: true });
        }
      })();
      """
  }
}
