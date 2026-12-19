import SwiftUI
import VisorKit

struct DiffLineCell: View {
  static let fontSize: CGFloat = 13.5
  static let gutter: CGFloat = numberWidth + Space.sm + markWidth
  static let height: CGFloat = 28
  private static let numberWidth: CGFloat = 40
  private static let markWidth: CGFloat = 18

  let line: PatchFile.Line?
  var old: Bool = true
  var new: Bool = true
  var highlighted: AttributedString?
  var changed: Range<Int>?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 0) {
      number(old && new ? line?.new ?? line?.old : old ? line?.old : line?.new)

      Text(mark).foregroundStyle(tint).frame(width: Self.markWidth, alignment: .leading)

      Text(shown)
        .foregroundStyle(line?.kind == .removed ? Palette.muted : Palette.text)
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
    var shown = highlighted.flatMap { $0.characters.isEmpty ? nil : $0 } ?? AttributedString(text)

    if let changed, changed.upperBound <= shown.characters.count, !changed.isEmpty {
      let start = shown.characters.index(shown.startIndex, offsetBy: changed.lowerBound)
      let end = shown.characters.index(shown.startIndex, offsetBy: changed.upperBound)

      shown[start..<end].backgroundColor = tint.opacity(0.3)
    }

    return shown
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
    case .added: Palette.green.opacity(0.08)
    case .removed: Palette.red.opacity(0.08)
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
