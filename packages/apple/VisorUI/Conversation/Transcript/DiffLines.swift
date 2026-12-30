import SwiftUI
import VisorKit

struct DiffLines: View {
  let lines: [ToolPresentation.DiffLine]
  var path: String?

  var body: some View {
    CodeColors(request: .init(text: lines.map(\.text).joined(separator: "\n"), path: path), fontSize: 13) { code in
      rows(colored: code?.lines)
    }
  }

  private func rows(colored: [AttributedString]?) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
        let marker = line.kind == .added ? "+ " : line.kind == .removed ? "- " : "  "
        let tone = line.kind == .added ? Palette.green : line.kind == .removed ? Palette.red : Palette.muted

        HStack(alignment: .top, spacing: 0) {
          Text(marker).foregroundStyle(tone)

          if let colored, colored.indices.contains(index) {
            Text(colored[index])
          } else {
            Text(line.text).foregroundStyle(tone)
          }
        }
        .font(.mono(13))
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 8)
        .padding(.vertical, 2)
        .background(
          line.kind == .added ? Palette.green.opacity(0.1) : line.kind == .removed ? Palette.red.opacity(0.1) : .clear
        )
      }
    }
    .clipShape(.rect(cornerRadius: 8))
  }
}
