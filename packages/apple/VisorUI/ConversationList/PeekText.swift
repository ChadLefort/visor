import SwiftUI
import VisorKit

struct PeekText: View {
  let text: String
  var lines = 6

  private var shown: String {
    text.split(separator: "\n").filter { !$0.hasPrefix("```") }.map { line in
      if let heading = line.wholeMatch(of: #/\s*#{1,6}\s+(.+)/#) { return "**\(heading.1)**" }

      return String(line.replacing(#/^\s*[-*]\s+/#, with: "• "))
    }
    .joined(separator: "\n")
  }

  var body: some View {
    Text(InlineMarkdown.read(shown)).lineSpacing(2).foregroundStyle(Palette.muted).lineLimit(lines)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
      #if os(macOS)
        .font(.desk(.body))
      #else
        .font(.subheadline)
      #endif
  }
}
