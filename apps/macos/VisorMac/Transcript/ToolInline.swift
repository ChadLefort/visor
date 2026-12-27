import SwiftUI
import VisorKit

struct ToolInline: View {
  @Environment(ConversationModel.self) private var model: ConversationModel?
  let call: ToolCall
  let expand: () -> Void

  private static let maxHeight: CGFloat = 360

  var body: some View {
    let shown = ToolPresentationCache.of(model?.current(call) ?? call)

    VStack(alignment: .leading, spacing: 0) {
      Divider().overlay(Palette.borderSubtle)

      Group {
        if !shown.diff.isEmpty {
          DiffLines(lines: shown.diff, path: shown.path).padding(Space.sm)
        } else {
          ToolCode(shown: shown, running: call.running)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: Self.maxHeight, alignment: .topLeading)
      .fixedSize(horizontal: false, vertical: true)
      .overlay(alignment: .topTrailing) {
        Button("Show the whole call", systemImage: "arrow.up.left.and.arrow.down.right", action: expand)
          .labelStyle(.iconOnly)
          .buttonStyle(DrawerToolStyle())
          .hint("Show the whole call")
          .padding(Space.xs)
      }
    }
  }
}

private struct ToolCode: View {
  let shown: ToolPresentation
  let running: Bool
  @State private var follows: Bool
  @State private var place = ScrollPosition(edge: .top)

  init(shown: ToolPresentation, running: Bool) {
    self.shown = shown
    self.running = running
    _follows = State(initialValue: running)
  }

  var body: some View {
    let output = shown.output
    let result = shown.outputCode(output)

    ScrollView([.vertical, .horizontal]) {
      VStack(alignment: .leading, spacing: Space.sm) {
        if let command = shown.command {
          HStack(alignment: .firstTextBaseline, spacing: 0) {
            Text("$ ").font(.mono(.body)).foregroundStyle(Palette.dim)
            ShikiCodeText(text: command, language: "bash", fontSize: 13)
          }
        }

        if let input = shown.inputCode { NumberedCode(code: input.code, from: 1) }

        if let result, let start = shown.startLine, !output.isEmpty {
          NumberedCode(code: result, from: start)
        } else if !output.isEmpty {
          ShikiCodeText(text: result?.text ?? output, language: result?.language, fontSize: 13).fixedSize()
        } else if shown.inputCode == nil {
          Text(running ? "Running…" : "No output").font(.desk(.body)).foregroundStyle(Palette.dim)
        }
      }
      .textSelection(.enabled)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm + 2)
    }
    .scrollPosition($place)
    .onScrollGeometryChange(for: CGFloat.self) {
      $0.contentSize.height
    } action: { _, _ in
      if follows { place.scrollTo(edge: .bottom) }
    }
    .onScrollPhaseChange { before, phase, context in
      let left = context.geometry.contentSize.height - context.geometry.visibleRect.maxY

      if phase == .interacting {
        follows = false
      } else if phase == .idle, before == .interacting || before == .decelerating {
        follows = left < 24
      }
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollEdgeFades([.vertical, .horizontal])
  }
}

private struct NumberedCode: View {
  let code: CodeHighlight.Request
  let from: Int

  var body: some View {
    let count = code.text.textLines.count

    HStack(alignment: .top, spacing: Space.md) {
      Text((from..<from + max(count, 1)).map(String.init).joined(separator: "\n"))
        .font(.mono(.body))
        .foregroundStyle(Palette.dim)
        .multilineTextAlignment(.trailing)
        .accessibilityHidden(true)
        .selectionDisabled()

      ShikiCodeText(text: code.text, path: code.path, language: code.language, fontSize: 13).fixedSize()
    }
  }
}
