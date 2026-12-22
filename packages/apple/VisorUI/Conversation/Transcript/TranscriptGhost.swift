import SwiftUI
import VisorKit

struct TranscriptGhost: View {
  @Environment(AppModel.self) private var app
  var label = "Loading the conversation"

  var body: some View {
    let sides = app.dashboard?.messageSides ?? false

    GhostFillLayout(spacing: 18) {
      ForEach(0..<18, id: \.self) { index in
        GhostTurnRow(index: index, sides: sides)
          .ghost(index, label: index == 0 ? label : nil)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .clipped()
  }
}

private struct GhostFillLayout: Layout {
  private static let fallbackHeight: CGFloat = 560
  let spacing: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width: CGFloat = if let proposed = proposal.width, proposed.isFinite { proposed } else { 360 }

    if let proposed = proposal.height, proposed.isFinite {
      return CGSize(width: width, height: proposed)
    }

    var height: CGFloat = 0

    for subview in subviews {
      let rowHeight = subview.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
      let next = height == 0 ? rowHeight : height + spacing + rowHeight

      if height > 0 && next > Self.fallbackHeight { break }

      height = next
    }

    return CGSize(width: width, height: height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var y = bounds.minY
    let rowProposal = ProposedViewSize(width: bounds.width, height: nil)

    for subview in subviews {
      if y >= bounds.maxY {
        // oxlint-disable-next-line visor/comments
        // SwiftUI centers unplaced Layout subviews, so rows past the viewport park below bounds where .clipped() hides them.
        subview.place(at: CGPoint(x: bounds.minX, y: bounds.maxY + 1), proposal: .zero)
        continue
      }

      let size = subview.sizeThatFits(rowProposal)

      subview.place(
        at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: size.height))
      y += size.height + spacing
    }
  }
}

private struct GhostTurnRow: View {
  private static let longLines = [0, 1, 3, 4, 7]
  private static let shortLines = [5, 6, 2]

  let index: Int
  let sides: Bool

  var body: some View {
    let cycle = index / 8

    switch index % 8 {
    case 0:
      userBubble(lineCount: 1, seed: cycle + 5)
    case 1:
      toolRow(seed: cycle + 4)
    case 2:
      assistantBlock(lineCount: 3, seed: cycle, picture: false)
    case 3:
      userBubble(lineCount: 2, seed: cycle + 1)
    case 4:
      assistantBlock(lineCount: 2, seed: cycle + 2, picture: true)
    case 5:
      userBubble(lineCount: 1, seed: cycle + 6)
    case 6:
      assistantBlock(lineCount: 4, seed: cycle + 3, picture: false)
    default:
      toolRow(seed: cycle + 5)
    }
  }

  private func userBubble(lineCount: Int, seed: Int) -> some View {
    let bubble = VStack(alignment: .leading, spacing: 4) {
      ForEach(0..<lineCount, id: \.self) { offset in
        Text(Self.proseLine(offset: offset, count: lineCount, seed: seed)).lineLimit(1)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .background(Palette.panelLight, in: .rect(cornerRadius: 18))

    return HStack(alignment: .top, spacing: sides ? nil : 12) {
      if sides {
        Spacer(minLength: 40)
        bubble
      } else {
        Circle().fill(Palette.border).frame(width: 26, height: 26)
        bubble
        Spacer(minLength: 40)
      }
    }
  }

  private func assistantBlock(lineCount: Int, seed: Int, picture: Bool) -> some View {
    HStack(alignment: .top, spacing: 12) {
      Circle().fill(Palette.border).frame(width: 26, height: 26)

      VStack(alignment: .leading, spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          ForEach(0..<lineCount, id: \.self) { offset in
            Text(Self.proseLine(offset: offset, count: lineCount, seed: seed)).lineLimit(1)
          }
        }

        if picture {
          RoundedRectangle(cornerRadius: 12)
            .fill(Palette.panelLight)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.borderSubtle))
            .frame(width: 210, height: 124)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func toolRow(seed: Int) -> some View {
    HStack(spacing: 10) {
      RoundedRectangle(cornerRadius: 4).fill(Palette.border).frame(width: 14, height: 14)
      Text(GhostSamples.line(seed)).font(ChatFont.subheadline).lineLimit(1)
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 11)
    .background(Palette.panel, in: .rect(cornerRadius: 14))
    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.borderSubtle))
    .underAssistant()
  }

  private static func proseLine(offset: Int, count: Int, seed: Int) -> String {
    if count == 1 {
      return GhostSamples.line(seed)
    }

    let pool = offset == count - 1 ? shortLines : longLines

    return GhostSamples.line(pool[(seed + offset) % pool.count])
  }
}
