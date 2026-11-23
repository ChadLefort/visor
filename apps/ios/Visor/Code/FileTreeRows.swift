import SwiftUI
import VisorKit

/// A `FileTree`'s rows as Code draws them: folders open and close in place, and each file is what
/// `file` makes of it, a link or a button around a `FileTreeLabel`.
struct FileTreeRows<File: View>: View {
  let rows: [FileTree.Row]
  @Binding var browsing: FileTree.Browsing
  @ViewBuilder let file: (FileTree.Row) -> File
  private var columns = TreeColumns()

  var body: some View {
    ForEach(rows) { row in
      if row.kind == .folder { folderRow(row) } else { file(row) }
    }
  }

  private func folderRow(_ row: FileTree.Row) -> some View {
    Button {
      withAnimation(.snappy(duration: 0.2)) { browsing.toggle(row.path) }
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "chevron.right")
          .font(.system(size: columns.chevron * 0.85, weight: .semibold))
          .foregroundStyle(Palette.dim)
          .rotationEffect(.degrees(row.isOpen ? 90 : 0))
          .frame(width: columns.chevron)

        // As big as a file's icon, so names line up.
        Image(systemName: row.isOpen ? "folder.fill" : "folder")
          .resizable()
          .scaledToFit()
          .foregroundStyle(Palette.muted)
          .frame(width: 18, height: 18)
          .frame(width: columns.icon)

        Text(row.name).font(.mono(14)).foregroundStyle(Palette.text).lineLimit(columns.lines)
          .truncationMode(.middle)

        Spacer(minLength: 8)

        if row.holdsChanges {
          Circle().fill(Palette.yellow).frame(width: 7, height: 7).accessibilityHidden(true)
        }
      }
      .padding(.leading, columns.indent(row))
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(row.holdsChanges ? "\(row.name), folder, changed inside" : "\(row.name), folder")
    .accessibilityValue(row.isOpen ? "Expanded" : "Collapsed")
    .accessibilityIdentifier("folder:\(row.path)")
  }
}

/// A file's row in the tree: its icon and name, in its git state's colour, with `detail` under the
/// name and `accessory` at the end.
struct FileTreeLabel<Accessory: View>: View {
  let row: FileTree.Row
  var detail: String?
  @ViewBuilder let accessory: Accessory
  private var columns = TreeColumns()

  var body: some View {
    HStack(spacing: 6) {
      Color.clear.frame(width: columns.chevron, height: 1)

      FileTypeIcon(path: row.name).frame(width: columns.icon)

      VStack(alignment: .leading, spacing: 1) {
        Text(row.name).font(.mono(14)).foregroundStyle(FileIcon.tint(row.status, base: Palette.text))
          .lineLimit(columns.lines).truncationMode(.middle)
        if let detail {
          Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(columns.lines).truncationMode(.middle)
        }
      }

      Spacer(minLength: 8)

      accessory
    }
    .padding(.leading, columns.indent(row))
    .contentShape(.rect)
  }
}

// The chevron and icon grow with the text only so far, and each level steps in the same small
// amount at every size, stopping after eight, so a deep name still fits on a phone.
struct TreeColumns: DynamicProperty {
  @Environment(\.dynamicTypeSize) private var typeSize
  @ScaledMetric(relativeTo: .body) private var scaledChevron = 14
  @ScaledMetric(relativeTo: .body) private var scaledIcon = 22

  var chevron: CGFloat { min(scaledChevron, 22) }
  var icon: CGFloat { min(scaledIcon, 30) }
  var lines: Int { typeSize.isAccessibilitySize ? 3 : 1 }

  func indent(_ row: FileTree.Row) -> CGFloat { CGFloat(min(row.depth, 8)) * 12 }
}
