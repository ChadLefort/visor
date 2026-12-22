import SwiftUI

struct GhostCardSections: View {
  let label: String
  let rows: [Int]

  var body: some View {
    ForEach(rows.indices, id: \.self) { section in
      let offset = rows.prefix(section).reduce(0, +)

      GhostTitle(section: section, wave: offset).cardTitle()

      SwipeCard(inset: 16) {
        ForEach(offset..<offset + rows[section], id: \.self) { index in
          GhostLines(index: index).ghostRow(index, label: label).cardRowSurface()
        }
      }
    }
  }
}
