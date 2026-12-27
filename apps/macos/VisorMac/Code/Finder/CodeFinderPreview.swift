import SwiftUI
import VisorKit

struct CodeFinderPreview: View {
  let preview: CodeFinderModel.Preview?
  let scrollLine: Int
  let scrollTick: Int
  @State private var width: CGFloat = 0

  var body: some View {
    VStack(spacing: 0) {
      if let preview {
        header(preview)

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        content(preview)
      } else {
        Color.clear
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func header(_ preview: CodeFinderModel.Preview) -> some View {
    HStack(spacing: Space.xs) {
      FileTypeIcon(path: preview.path, size: 13)

      Text(preview.line.map { "\(preview.path):\($0)" } ?? preview.path)
        .font(.mono(.caption))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .truncationMode(.middle)

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.md)
    .frame(height: 32)
  }

  @ViewBuilder
  private func content(_ preview: CodeFinderModel.Preview) -> some View {
    if preview.loading {
      LoadingRing(size: .small)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else if let unavailable = preview.unavailable {
      Text(unavailable)
        .font(.desk(.body))
        .foregroundStyle(Palette.dim)
        .multilineTextAlignment(.center)
        .padding(Space.lg)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    } else {
      let gutterWidth = max(32, CGFloat(String(preview.lines.count).count) * 8 + 14)

      ScrollViewReader { scroller in
        ScrollView([.vertical, .horizontal]) {
          LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(Array(preview.lines.enumerated()), id: \.offset) { index, line in
              let number = index + 1
              let focused = preview.line == number

              HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
                Text("\(number)")
                  .font(.mono(.caption))
                  .monospacedDigit()
                  .foregroundStyle(focused ? Palette.accent : Palette.dim.opacity(0.75))
                  .frame(width: gutterWidth, alignment: .trailing)

                Text(line)
                  .font(.mono(.caption))
                  .foregroundStyle(Palette.text)
                  .fixedSize(horizontal: true, vertical: false)

                Spacer(minLength: Space.md)
              }
              .padding(.trailing, Space.md)
              .frame(minHeight: 20, alignment: .leading)
              .background(focused ? Palette.accent.opacity(0.16) : Color.clear)
              .id(number)
            }
          }
          .frame(minWidth: width, alignment: .leading)
          .padding(.vertical, Space.sm)
        }
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          width = $0
        }
        .scrollEdgeFades()
        .onChange(of: scrollTick, initial: true) { _, _ in
          guard !preview.lines.isEmpty else { return }

          let clamped = min(max(scrollLine, 1), preview.lines.count)

          scroller.scrollTo(clamped, anchor: .leading)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}
