import SwiftUI
import VisorKit

struct HomeRingButton: View {
  @Environment(AppModel.self) private var app
  let open: () -> Void

  var body: some View {
    let limits = HomeUsageLimit.tightest(app)

    // oxlint-disable-next-line visor/comments -- a toolbar button would draw this as a one-color symbol; a plain view keeps its number
    UsageRingFace(limits: limits, size: 36)
      .frame(width: 44, height: 44)
      .controlGlass(in: .circle)
      .contentShape(.circle)
      .onTapGesture(perform: open)
      .contextMenu { HomeUsageCornerPicker() }
      .accessibilityElement(children: .combine)
      .accessibilityHint(
        limits.first.map { [$0.label, $0.limit.resetText].compactMap { $0 }.joined(separator: " · ") } ?? ""
      )
      .accessibilityAddTraits(.isButton)
      .accessibilityAction { open() }
  }
}
