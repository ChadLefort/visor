import SwiftUI
import VisorKit

struct DiffFileHeader<Actions: View>: View {
  let file: PatchFile
  let open: Bool
  let viewed: Binding<Bool>?
  let fold: () -> Void
  @ViewBuilder let actions: Actions

  static var height: CGFloat { 54 }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      row(blocks: true, labelled: true)
      row(blocks: false, labelled: true)
      row(blocks: false, labelled: false)
    }
    .font(.mono(.caption))
    .padding(.horizontal, Space.lg)
    .frame(height: Self.height)
  }

  private func row(blocks: Bool, labelled: Bool) -> some View {
    let seen = viewed?.wrappedValue ?? false

    return HStack(spacing: 10) {
      Button(action: fold) {
        HStack(spacing: 10) {
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
          FileTypeIcon(path: file.path, size: 15)
          Text(file.path).font(.mono(.body)).foregroundStyle(seen ? Palette.dim : Palette.text)
            .lineLimit(1).truncationMode(.head)

          if let previous = file.from {
            Text("from \(previous)").font(.mono(.caption)).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(
              .head)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      Text(FileIcon.letter(file.change)).fontWeight(.bold).foregroundStyle(FileIcon.tint(file.change))
      Text("+\(file.added)").foregroundStyle(Palette.green)
      Text("−\(file.removed)").foregroundStyle(Palette.red)

      if blocks { DiffBlocks(added: file.added, removed: file.removed) }

      Spacer(minLength: Space.xs)

      if let viewed {
        Button {
          viewed.wrappedValue.toggle()
        } label: {
          let label = Label("Viewed", systemImage: seen ? "checkmark.square.fill" : "square")

          if labelled { label } else { label.labelStyle(.iconOnly) }
        }
        .buttonStyle(BoardButtonStyle(small: true))
        .foregroundStyle(seen ? Palette.accent : Palette.muted)
        .help(seen ? "Mark as not viewed" : "Mark as viewed")
        .accessibilityAddTraits(seen ? .isSelected : [])
      }

      actions.labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.muted)
    }
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- a lazy stack drops a header that a jump scrolls far past without calling it hidden
  /// Says whether a file's header is on screen, also once a jump has scrolled it out of the lazy stack.
  func onFileVisibilityChange(_ changed: @escaping (Bool) -> Void) -> some View {
    onScrollVisibilityChange(threshold: 0.01, changed)
      .onDisappear { changed(false) }
  }
}

struct DiffBlocks: View {
  let added: Int
  let removed: Int

  var body: some View {
    let total = added + removed
    let green = total == 0 ? 0 : Int((Double(added) / Double(total) * 5).rounded())
    let red = total == 0 ? 0 : 5 - green

    HStack(spacing: 2) {
      ForEach(0..<5, id: \.self) { index in
        RoundedRectangle(cornerRadius: 2)
          .fill(index < green ? Palette.green : index < green + red ? Palette.red : Palette.text.opacity(0.15))
          .frame(width: 8, height: 8)
      }
    }
    .accessibilityHidden(true)
  }
}

struct DiffHunkHeader: View {
  let header: String

  var body: some View {
    Text(header).font(.mono(.caption)).foregroundStyle(Palette.muted).lineLimit(1)
      .padding(.leading, DiffMetrics.gutter)
      .padding(.trailing, Space.lg)
      .frame(maxWidth: .infinity, minHeight: DiffMetrics.height, alignment: .leading)
  }
}
