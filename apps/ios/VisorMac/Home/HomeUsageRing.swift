import SwiftUI
import VisorKit

struct HomeUsageRing: View {
  let tightest: HomeUsageLimit?
  let openPage: (String?) -> Void
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      UsageRingFace(tightest: tightest)
    }
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .help(tightest.map { "\($0.label) · \($0.limit.resets)" } ?? "Usage")
    .popover(isPresented: $open, arrowEdge: .bottom) {
      HomeUsagePopover { provider in
        open = false
        openPage(provider)
      }
      .failureAlert()
    }
    #if DEBUG
      .task { if DemoMode.panel == "usage" { open = true } }
    #endif
  }
}
