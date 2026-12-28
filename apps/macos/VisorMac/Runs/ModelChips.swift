import SwiftUI
import VisorKit

struct ModelChips: View {
  @Environment(AppModel.self) private var app
  let model: ChosenModel?
  let unset: String
  var label = "Model"
  var inVm = false
  let change: (ChosenModel?) -> Void
  @State private var picking = false

  var body: some View {
    Button {
      picking = true
    } label: {
      if let model {
        ModelChipLabel(
          model: (model.provider, option.map(ComposerLook.chipName) ?? model.modelId), thinking: nil, open: picking)
      } else {
        ChipFace(symbol: "cpu", name: unset, open: picking)
      }
    }
    .accessibilityLabel(label)
    .anchoredPopover(isPresented: $picking, arrowEdge: .top) {
      ModelPickerSheet(
        selected: model?.reference, inVm: inVm, useDefault: { change(nil) }, unsetName: unset
      ) { option in
        change(ChosenModel(option, thinking: model?.thinking ?? SplitLine.startingThinking))
      }
    }

    if let option, let thinking = model?.thinking {
      ThinkingChip(levels: option.thinkingLevels, level: thinking) { change(ChosenModel(option, thinking: $0)) }
    }
  }

  private var option: ModelOption? {
    app.catalog.models.first { $0.provider == model?.provider && $0.id == model?.modelId }
  }
}
