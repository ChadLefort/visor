import AppIntents
import SwiftUI
import WidgetKit

/// Talk to Visor, for the Action button, Control Center and the Lock Screen.
struct TalkToVisorControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "visor.talk") {
      ControlWidgetButton(action: TalkToVisorIntent()) {
        Label("Talk to Visor", systemImage: "waveform")
      }
    }
    .displayName("Talk to Visor")
    .description("Opens Sentinel and starts listening.")
  }
}

/// What's waiting on the owner, one press away.
struct NeedsYouControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "visor.needs") {
      ControlWidgetButton(action: OpenNeedsYouIntent()) {
        Label("Needs you", systemImage: "tray")
      }
    }
    .displayName("Needs you")
    .description("Opens what's waiting on you.")
  }
}
