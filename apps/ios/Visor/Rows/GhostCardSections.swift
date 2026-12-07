import SwiftUI

struct GhostCardSections: View {
  let label: String
  let rows: [Int]

  var body: some View {
    ForEach(rows.indices, id: \.self) { section in
      let offset = rows.prefix(section).reduce(0, +)

      Text(GhostSamples.line(section + 2))
        .lineLimit(1)
        .frame(maxWidth: 120, alignment: .leading)
        .ghost(offset)
        .cardTitle()

      SwipeCard(inset: 16) {
        ForEach(offset..<offset + rows[section], id: \.self) { index in
          VStack(alignment: .leading, spacing: 3) {
            Text(GhostSamples.line(index)).lineLimit(1)
            Text(GhostSamples.line(index + 3)).font(.caption).lineLimit(1)
          }
          .ghostRow(index, label: label)
          .cardRowSurface()
        }
      }
    }
  }
}
