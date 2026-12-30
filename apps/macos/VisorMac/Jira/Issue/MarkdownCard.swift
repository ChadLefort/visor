import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- a lazy stack builds only the rows on screen
/// A card of Markdown a block a row, drawn in slices as list rows draw cards, so in a lazy stack only the blocks on
/// screen are built.
struct MarkdownCard<Heading: View>: View {
  let text: String
  var images = ImagePolicy.none
  var note: String?
  @ViewBuilder let heading: Heading

  var body: some View {
    let blocks = MarkdownRead.of(text).blocks
    let last = blocks.count - 1

    HStack(spacing: Space.xs) { heading }
      .font(.desk(.row))
      .padding(.horizontal, PageCard.side)
      .frame(maxWidth: .infinity, minHeight: Self.header, alignment: .leading)
      .background(CardSlice(first: true, last: blocks.isEmpty && note == nil, band: true))

    if let note {
      Text(note).font(.desk(.caption)).foregroundStyle(Palette.muted)
        .padding(.horizontal, PageCard.side)
        .padding(.top, Space.md)
        .padding(.bottom, blocks.isEmpty ? Space.md : 0)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(CardSlice(first: false, last: blocks.isEmpty))
    }

    ForEach(blocks.indices, id: \.self) { index in
      MarkdownBlockView(block: blocks[index], images: images)
        .font(.desk(.reading))
        .padding(.horizontal, PageCard.side)
        .padding(.top, index == 0 ? (note == nil ? Space.md : Space.xs) : gap(blocks, above: index))
        .padding(.bottom, index == last ? Space.md : 0)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(CardSlice(first: false, last: index == last, hairline: index == 0 && note == nil))
    }
  }

  private func gap(_ blocks: [MarkdownBlock], above index: Int) -> CGFloat {
    MarkdownProse.gap(after: blocks[index - 1], before: blocks[index])
  }

  private static var header: CGFloat { 49 }
}
