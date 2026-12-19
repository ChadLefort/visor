import SwiftUI
import VisorKit

struct HomeUsageRing: View {
  @Environment(AppModel.self) private var app
  let percent: Double
  let openPage: () -> Void
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      UsageRing(percent: percent)
    }
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .help("Usage")
    .accessibilityLabel("Usage \(UsagePercent.text(percent))")
    .popover(isPresented: $open, arrowEdge: .bottom) {
      UsageSheet(app) {
        open = false
        openPage()
      }
      .failureAlert()
    }
    #if DEBUG
      .task { if DemoMode.panel == "usage" { open = true } }
    #endif
  }
}
