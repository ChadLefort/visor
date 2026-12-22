import SwiftUI
import VisorKit

extension Project {
  func wash(_ share: Double) -> Color? { tint?.opacity(share) }
}

struct ProjectLabel: View {
  let project: Project
  var iconSize: CGFloat = 16
  var font = Font.system(size: 13, weight: .medium)
  var color = Palette.text

  var body: some View {
    HStack(spacing: 6) {
      ProjectIcon(project: project, size: iconSize)
      Text(project.name).font(font).foregroundStyle(color).lineLimit(1).truncationMode(.middle)
    }
    .help(project.path)
    .accessibilityElement(children: .combine)
  }
}
