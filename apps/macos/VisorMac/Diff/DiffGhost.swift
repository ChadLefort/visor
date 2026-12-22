import SwiftUI

struct DiffGhost: View {
  let label: String

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xl) {
      ForEach(0..<2, id: \.self) { file in
        VStack(alignment: .leading, spacing: 0) {
          HStack(spacing: 10) {
            Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold))
            Text("src/\(GhostSamples.line(file + 5).prefix(18)).ts").font(.mono(13.5))
            Text("+12 −4").font(.mono(12.5))
          }
          .lineLimit(1)
          .padding(.horizontal, Space.lg)
          .frame(maxWidth: .infinity, minHeight: DiffFileHeader<EmptyView>.height, alignment: .leading)
          .ghost(file * 2, label: file == 0 ? label : nil)

          Rectangle().fill(Palette.borderSubtle).frame(height: 1)

          VStack(alignment: .leading, spacing: 7) {
            ForEach(0..<(file == 0 ? 9 : 5), id: \.self) { line in
              Text(GhostSamples.line(file + line).prefix(14 + (line * 7) % 30))
                .font(.mono(12.5))
                .padding(.leading, CGFloat(line % 3) * 16)
            }
          }
          .lineLimit(1)
          .padding(Space.lg)
          .ghost(file * 2 + 1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.panel, in: .rect(cornerRadius: Space.cardRadius))
        .overlay { RoundedRectangle(cornerRadius: Space.cardRadius).strokeBorder(Palette.borderSubtle) }
      }
    }
  }
}
