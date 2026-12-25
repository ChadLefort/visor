import SwiftUI

struct EditorGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.xs) {
        Image(systemName: "doc.text").font(.system(size: 12))
        Text("README.md").font(.system(size: 12.5, weight: .medium))
      }
      .padding(.horizontal, Space.sm)
      .frame(height: 28)
      .background(Palette.text.opacity(0.06), in: .rect(cornerRadius: Space.xs))
      .ghost(0, label: "Loading the editor")
      .padding(.horizontal, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .editorTabStrip()

      VStack(alignment: .leading, spacing: 9) {
        ForEach(0..<18, id: \.self) { line in
          HStack(spacing: Space.lg) {
            Text("\(line + 1)").frame(width: 24, alignment: .trailing)
            Text(GhostSamples.line(line).prefix(12 + (line * 11) % 36))
              .padding(.leading, CGFloat(line % 4 == 0 ? 0 : (line % 3) + 1) * 14)
          }
          .font(.mono(12.5))
          .lineLimit(1)
          .ghost(line / 3 + 1)
        }
      }
      .padding(Space.lg)

      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}
