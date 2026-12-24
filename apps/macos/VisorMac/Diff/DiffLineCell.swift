import SwiftUI
import VisorKit

struct DiffLineCell: View {
  static let fontSize: CGFloat = 13.5
  static let gutter: CGFloat = numberWidth + Space.sm + markWidth
  static let height: CGFloat = 28
  private static let numberWidth: CGFloat = 40
  private static let markWidth: CGFloat = 18
  private static let lineTint = 0.08
  private static let wordTint = 0.3

  let line: PatchFile.Line?
  var old: Bool = true
  var new: Bool = true
  var colors: CodeHighlight?
  var index = 0
  var changed: Range<Int>?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 0) {
      number(old && new ? line?.new ?? line?.old : old ? line?.old : line?.new)

      Text(mark).foregroundStyle(tint).frame(width: Self.markWidth, alignment: .leading)

      Text(shown)
        .foregroundStyle(plain)
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
    }
    .font(.mono(Self.fontSize))
    .lineSpacing(6)
    .padding(.trailing, Space.md)
    .padding(.vertical, 5)
    .frame(maxWidth: .infinity, minHeight: Self.height, maxHeight: .infinity, alignment: .topLeading)
    .background { background }
    .accessibilityElement(children: .combine)
    .accessibilityLabel(label)
  }

  private var shown: AttributedString {
    let highlighted = line.flatMap { colors?.attributed(line: index, text: $0.text, fontSize: Self.fontSize) }
    var shown = highlighted.flatMap { $0.characters.isEmpty ? nil : $0 } ?? AttributedString(text)

    if let changed, changed.upperBound <= shown.characters.count, !changed.isEmpty {
      let start = shown.characters.index(shown.startIndex, offsetBy: changed.lowerBound)
      let end = shown.characters.index(shown.startIndex, offsetBy: changed.upperBound)

      shown[start..<end].backgroundColor = tint.opacity(Self.wordTint)

      for (color, range) in shown[start..<end].runs[\.foregroundColor] {
        shown[range].foregroundColor = readable(color ?? plain)
      }
    }

    return shown
  }

  private var plain: Color { line?.kind == .removed ? Palette.muted : Palette.text }

  private func readable(_ color: Color) -> Color {
    let theme = ThemeStore.shared.theme

    guard let panel = theme.hex("panel").flatMap(RGB.init(hex:)),
      let tint = theme.hex(line?.kind == .removed ? "red" : "green").flatMap(RGB.init(hex:))
    else { return color }

    let word = panel.mixed(toward: tint, by: Self.lineTint).mixed(toward: tint, by: Self.wordTint)

    return Color(hexString: theme.readable(RGB(color), on: [word]).hex) ?? color
  }

  private var text: String {
    guard let line, !line.text.isEmpty else { return " " }

    return line.text
  }

  private var mark: String {
    switch line?.kind {
    case .added: "+"
    case .removed: "−"
    default: ""
    }
  }

  private var tint: Color { line?.kind == .removed ? Palette.red : Palette.green }

  private func number(_ value: Int?) -> some View {
    Text(value.map(String.init) ?? "")
      .foregroundStyle(Palette.dim)
      .frame(width: Self.numberWidth, alignment: .trailing)
      .padding(.trailing, Space.sm)
  }

  @ViewBuilder
  private var background: some View {
    switch line?.kind {
    case .added: Palette.green.opacity(Self.lineTint)
    case .removed: Palette.red.opacity(Self.lineTint)
    case nil: DiffHatch()
    default: Color.clear
    }
  }

  private var label: String {
    switch line?.kind {
    case .added: "Added: \(text)"
    case .removed: "Removed: \(text)"
    case nil: "No line"
    default: text
    }
  }
}

extension RGB {
  fileprivate init(_ color: Color) {
    let resolved = color.resolve(in: EnvironmentValues())
    let channel = { (value: Float) in UInt8((min(max(value, 0), 1) * 255).rounded()) }

    self.init(red: channel(resolved.red), green: channel(resolved.green), blue: channel(resolved.blue))
  }
}

struct DiffHatch: View {
  var body: some View {
    Canvas { context, size in
      var path = Path()
      var x = -size.height

      while x < size.width {
        path.move(to: CGPoint(x: x, y: size.height))
        path.addLine(to: CGPoint(x: x + size.height, y: 0))
        x += 8
      }

      context.stroke(path, with: .color(Palette.border.opacity(0.6)), lineWidth: 1)
    }
    .background(Palette.panelDark)
    .accessibilityHidden(true)
  }
}
