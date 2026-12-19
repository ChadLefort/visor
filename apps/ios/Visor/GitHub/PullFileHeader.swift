import SwiftUI
import VisorKit

struct PullFileHeader: View {
  let file: PatchFile
  let open: Bool
  let seen: Bool
  let toggle: () -> Void
  let mark: () -> Void

  var body: some View {
    HStack(spacing: 8) {
      Button(action: toggle) {
        HStack(spacing: 8) {
          Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
          FileTypeIcon(path: file.path, size: 16)
          VStack(alignment: .leading, spacing: 1) {
            Text(file.path).font(.mono(13, weight: .medium)).foregroundStyle(seen ? Palette.muted : Palette.text)
              .lineLimit(1)
            if let previous = file.from { Text("from \(previous)").font(.caption).foregroundStyle(Palette.dim) }
          }
          Spacer(minLength: 12)
          Text("+\(file.added)").foregroundStyle(Palette.green)
          Text("−\(file.removed)").foregroundStyle(Palette.red)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(file.path)
      .accessibilityValue(open ? "Shown" : "Folded")
      .accessibilityHint(open ? "Folds this file" : "Shows this file")

      Button(action: mark) {
        Image(systemName: seen ? "checkmark.square.fill" : "square").font(.body)
          .foregroundStyle(seen ? Palette.accent : Palette.dim)
          .frame(width: 32, height: 32)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Viewed \(file.path)")
      .accessibilityAddTraits(seen ? .isSelected : [])
    }
    .font(.mono(12))
    .padding(.leading, 12)
    .padding(.trailing, 6)
    .padding(.vertical, 6)
  }
}
