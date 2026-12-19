import SwiftUI
import VisorKit

struct ToolInline: View {
  let call: ToolCall
  let expand: () -> Void

  private static let maxHeight: CGFloat = 360

  var body: some View {
    let shown = ToolPresentation(call)
    let output = shown.output

    VStack(alignment: .leading, spacing: 0) {
      Divider().overlay(Palette.borderSubtle)

      Group {
        if !shown.diff.isEmpty {
          DiffLines(lines: shown.diff, path: shown.path).padding(Space.sm)
        } else if output.isEmpty {
          Text(call.running ? "Running…" : "No output").font(.system(size: 13)).foregroundStyle(Palette.dim)
            .padding(Space.md)
        } else {
          NumberedCode(text: output, path: shown.path)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: Self.maxHeight, alignment: .topLeading)
      .fixedSize(horizontal: false, vertical: true)
      .overlay(alignment: .topTrailing) {
        Button("Show the whole call", systemImage: "arrow.up.left.and.arrow.down.right", action: expand)
          .labelStyle(.iconOnly)
          .buttonStyle(DrawerToolStyle())
          .help("Show the whole call")
          .padding(Space.xs)
      }
    }
  }
}

private struct NumberedCode: View {
  let text: String
  let path: String?

  var body: some View {
    let count = text.split(separator: "\n", omittingEmptySubsequences: false).count

    ScrollView([.vertical, .horizontal]) {
      HStack(alignment: .top, spacing: Space.md) {
        Text((1...max(count, 1)).map(String.init).joined(separator: "\n"))
          .font(.mono(13))
          .foregroundStyle(Palette.dim)
          .multilineTextAlignment(.trailing)
          .accessibilityHidden(true)

        ShikiCodeText(text: text, path: path, fontSize: 13).textSelection(.enabled).fixedSize()
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm + 2)
    }
    .scrollBounceBehavior(.basedOnSize)
  }
}
