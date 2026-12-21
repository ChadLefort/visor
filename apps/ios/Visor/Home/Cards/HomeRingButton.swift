import SwiftUI
import VisorKit

struct HomeRingButton: View {
  @Environment(AppModel.self) private var app
  let open: () -> Void

  var body: some View {
    let tightest = HomeUsageLimit.tightest(app).first

    // oxlint-disable-next-line visor/comments -- toolbar buttons tint their labels as one-color symbols
    // A plain view keeps its number; a toolbar button would draw it as a one-color symbol.
    UsageRingFace(tightest: tightest)
      .frame(width: 44, height: 44)
      .glassEffect(Palette.glass.interactive(), in: .circle)
      .contentShape(.circle)
      .onTapGesture(perform: open)
      .contextMenu { HomeUsageCornerPicker() }
      .accessibilityElement(children: .combine)
      .accessibilityHint(
        tightest.map { [$0.label, $0.limit.resetText].compactMap { $0 }.joined(separator: " · ") } ?? ""
      )
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { open() }
  }
}
