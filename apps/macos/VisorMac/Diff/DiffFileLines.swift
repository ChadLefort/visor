import SwiftUI
import VisorKit

struct DiffFileLines<Note: View>: View {
  let text: DiffText
  let colors: DiffColors.File
  var comment: ((PatchFile.Line) -> Void)?
  @ViewBuilder let note: (DiffNote) -> Note

  var body: some View {
    if text.pieces.isEmpty {
      Text(Sentences.shared.noLinesToShow).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
        .padding(Space.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // oxlint-disable-next-line visor/comments -- a lazy stack counts every row again when a row isn't always a single view
    // The stack makes each piece one view whatever it is.
    ForEach(text.pieces) { piece in
      VStack(spacing: 0) {
        switch piece {
        case .hunk(_, let header): DiffHunkHeader(header: header)
        case .code(let code):
          DiffCodeBlock(code: code, selection: text.selection, colors: colors, comment: comment)
            .id(ObjectIdentifier(code))
        case .note(let noted): note(noted).padding(.leading, DiffMetrics.gutter)
        }
      }
      .background(Palette.panel)
    }
  }
}

private struct DiffCodeBlock: View {
  let code: DiffCode
  let selection: DiffSelection
  let colors: DiffColors.File
  let comment: ((PatchFile.Line) -> Void)?
  @State private var hovered: DiffCell?

  var body: some View {
    DiffCodeCanvas(
      code: code, selection: selection, highlight: colors.highlight, ink: .current, comment: comment,
      hovered: $hovered
    )
    .overlay(alignment: .topLeading) {
      if let comment, let hovered, let side = code.side(hovered) {
        commentButton { comment(side.line) }
          .frame(width: code.frame(of: hovered).width, height: code.frame(of: hovered).height, alignment: .leading)
          .background { Palette.accent.opacity(0.08).allowsHitTesting(false) }
          .offset(x: code.frame(of: hovered).minX, y: code.frame(of: hovered).minY)
      }
    }
  }

  private func commentButton(_ action: @escaping () -> Void) -> some View {
    Button("Comment on this line", systemImage: "plus.bubble.fill", action: action)
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)
      .font(.system(size: 12))
      .foregroundStyle(Palette.accent)
      .padding(.leading, 4)
      .hint("Comment on this line")
  }
}

private struct DiffCodeCanvas: NSViewRepresentable {
  let code: DiffCode
  let selection: DiffSelection
  let highlight: CodeHighlight?
  let ink: DiffInk
  let comment: ((PatchFile.Line) -> Void)?
  @Binding var hovered: DiffCell?

  func makeNSView(context: Context) -> DiffCodeView { DiffCodeView() }

  func updateNSView(_ view: DiffCodeView, context: Context) {
    view.comment = comment
    view.hover = comment == nil ? { _ in } : { hovered = $0 }
    view.show(code, selection: selection, highlight: highlight, ink: ink)
  }

  func sizeThatFits(_ proposal: ProposedViewSize, nsView: DiffCodeView, context: Context) -> CGSize? {
    guard let width = proposal.width, width > 0, width.isFinite else { return nil }

    code.fit(to: width)

    return CGSize(width: width, height: code.fit.height)
  }
}
