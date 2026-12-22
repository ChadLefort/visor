import SwiftUI

struct ChoiceChip<Choices: View>: View {
  let title: String
  let symbol: String
  let name: String
  @ViewBuilder let choices: Choices

  var body: some View {
    Menu {
      choices.pickerStyle(.inline).labelsHidden()
    } label: {
      ChipFace(symbol: symbol, name: name)
    }
    .boardPopUp()
    .accessibilityLabel(title)
    .accessibilityValue(name)
  }
}

struct ChipFace: View {
  let symbol: String
  let name: String
  var open = false

  var body: some View {
    HStack(spacing: 6) {
      Image(systemName: symbol).font(ChatFont.caption)
      Text(name).font(ChatFont.chip).lineLimit(1)
      ChipChevron()
    }
    .foregroundStyle(Palette.muted)
    .chip(open: open)
    .accessibilityElement(children: .combine)
  }
}
