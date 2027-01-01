import SwiftUI
import VisorKit

struct EditorGhost: View {
  @Environment(\.paneModel) private var pane

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: Space.xs) {
        Image(systemName: "doc.text").font(.system(size: 12))
        Text("README.md").font(.desk(.note, weight: .medium))
      }
      .padding(.horizontal, Space.sm)
      .frame(height: EditorTabLook.height)
      .background(Palette.text.opacity(0.06), in: EditorTabLook.shape(flush: pane == nil ? nil : .leading))
      .ghost(0, label: "Loading the editor")
      .editorTabStrip(flush: pane == nil ? [] : .horizontal)

      bar(height: 26, fill: Palette.panel) {
        Text("src")
        Text("README.md")
      }
      .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

      CodeLinesGhost()

      bar(height: 30, fill: Palette.named("sidebar")) {
        Text("docs/README.md")
        Spacer()
        Text("Markdown  Ln 1, Col 1")
      }
      .overlay(alignment: .top) { Rectangle().fill(Palette.border).frame(height: 1) }
    }
  }

  private func bar(height: CGFloat, fill: Color, @ViewBuilder words: () -> some View) -> some View {
    HStack(spacing: Space.md, content: words)
      .font(.mono(12))
      .lineLimit(1)
      .ghost(1)
      .padding(.horizontal, Space.md)
      .frame(maxWidth: .infinity, minHeight: height, maxHeight: height, alignment: .leading)
      .background(fill)
  }
}

private struct CodeLinesGhost: View {
  private let look = CodeSkeleton.shared

  var body: some View {
    GeometryReader { room in
      VStack(spacing: 0) {
        ForEach(0..<max(Int((room.size.height / look.lineHeight).rounded(.up)), 1), id: \.self) { index in
          HStack(spacing: 0) {
            Text("\(index + 1)")
              .textRenderer(PlainText())
              .frame(width: look.numberEnd, alignment: .trailing)
              .frame(width: look.gutter, alignment: .leading)

            CodeLineGhost(index: index)
          }
          .lineLimit(1)
          .frame(maxWidth: .infinity, minHeight: look.lineHeight, maxHeight: look.lineHeight, alignment: .leading)
          .ghost(index + 1)
        }
      }
      .font(.mono(.body))
      .padding(.vertical, Space.xs)
    }
    .clipped()
  }
}

private struct PlainText: TextRenderer {
  func draw(layout: Text.Layout, in context: inout GraphicsContext) { for line in layout { context.draw(line) } }
}

struct CodeLineGhost: View {
  let index: Int

  var body: some View {
    let line = CodeSkeleton.shared.line(index)

    HStack(spacing: 0) {
      Text(String(repeating: " ", count: line.indent * CodeSkeleton.shared.tab)).hidden()
      Text(String(repeating: "x", count: line.length))
    }
  }
}
