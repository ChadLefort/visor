import SwiftUI
import VisorKit

struct DiffGhost: View {
  let label: String

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(CodeSkeleton.shared.diffFiles.enumerated()), id: \.offset) { file, lines in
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
          ForEach(0..<lines, id: \.self) { line in
            CodeLineGhost(index: line)
              .font(.mono(DiffMetrics.fontSize))
              .padding(.leading, DiffMetrics.gutter)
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
