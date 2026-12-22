import SwiftUI
import VisorKit

/// A chat on its way: its own rows with bones for words, ending where the latest message ends. It breathes as
/// one, so a tall window doesn't animate dozens of bones on their own.
struct TranscriptGhost: View {
  var label = "Loading the conversation"
  var gap = TranscriptRoom.gap
  var named = ProseLook.namesVisor
  var capsOwner = true

  private static let shortest: CGFloat = 60

  var body: some View {
    GeometryReader { room in
      let count = Int(room.size.height / (Self.shortest + gap)) + 1

      VStack(alignment: .leading, spacing: gap) {
        ForEach((0..<count).reversed(), id: \.self) { back in GhostTurn(back: back, named: named) }
      }
      .fixedSize(horizontal: false, vertical: true)
      .environment(\.ownerMessageWidth, capsOwner ? TranscriptRoom.ownerWidth(in: room.size.width) : nil)
      .ghost(label: label)
      .frame(width: room.size.width, height: room.size.height, alignment: .bottom)
    }
    .clipped()
  }
}

/// A row of the sample chat, counted back from the latest.
private struct GhostTurn: View {
  let back: Int
  let named: Bool

  var body: some View {
    switch back % 7 {
    case 0: reply([4, 2])
    case 1: tool
    case 2: owner(1)
    case 3: reply([3])
    case 4: tool
    case 5: reply([1])
    default: owner(2)
    }
  }

  private func reply(_ paragraphs: [Int]) -> some View {
    AssistantRow {
      AvatarBone(size: AssistantMark.size)
    } content: {
      VStack(alignment: .leading, spacing: 12) {
        if named { AssistantName(name: "Visor") }

        VStack(alignment: .leading, spacing: ProseLook.blockGap) {
          ForEach(paragraphs.indices, id: \.self) { words(paragraphs[$0], from: back + $0) }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func owner(_ sentences: Int) -> some View {
    OwnerRow(ghost: true) { words(sentences, from: back) }
  }

  private var tool: some View {
    HStack(spacing: 10) {
      RoundedRectangle(cornerRadius: 4).fill(Palette.border).frame(width: 14, height: 14)
      Text(GhostSamples.line(back)).font(ProseLook.tool).lineLimit(1)
    }
    .toolBatchHeader()
    .underAssistant()
    .padding(.leading, -ToolBatchView.inset)
  }

  private func words(_ sentences: Int, from start: Int) -> some View {
    Text((start..<start + sentences).map(GhostSamples.line).joined(separator: " "))
      .font(ProseLook.body)
      .lineSpacing(ProseLook.lineSpacing)
  }
}
