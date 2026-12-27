import SwiftUI

struct DiffGhost: View {
  let label: String

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(0..<2, id: \.self) { file in
        HStack(spacing: 10) {
          Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold))
          Text("src/\(GhostSamples.line(file + 5).prefix(18)).ts").font(.mono(.body))
          Text("+12 −4").font(.mono(.caption))
        }
        .lineLimit(1)
        .ghost(file * 2, label: file == 0 ? label : nil)
        .padding(.horizontal, Space.lg)
        .frame(maxWidth: .infinity, minHeight: DiffFileHeader<EmptyView>.height, alignment: .leading)
        .background(Palette.panel)
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

        VStack(alignment: .leading, spacing: 0) {
          ForEach(0..<(file == 0 ? 12 : 8), id: \.self) { line in
            Text(GhostSamples.line(file + line).prefix(14 + (line * 7) % 30))
              .font(.mono(DiffMetrics.fontSize))
              .padding(.leading, DiffMetrics.gutter + CGFloat(line % 3) * 16)
              .frame(height: DiffMetrics.height)
          }
        }
        .lineLimit(1)
        .ghost(file * 2 + 1)

        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      }
    }
  }
}
