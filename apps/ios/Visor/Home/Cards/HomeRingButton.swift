import SwiftUI
import VisorKit

struct HomeRingButton: View {
  @Environment(AppModel.self) private var app
  let open: () -> Void

  var body: some View {
    let tightest = HomeUsageLimit.tightest(app).first

    // oxlint-disable-next-line visor/comments -- a toolbar button would draw this as a one-color symbol; a plain view keeps its number
    UsageRingFace(tightest: tightest)
      .frame(width: 44, height: 44)
      .controlGlass(in: .circle)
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
