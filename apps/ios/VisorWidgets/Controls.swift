import AppIntents
import SwiftUI
import WidgetKit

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

struct AskVisorControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "visor.ask") {
      ControlWidgetButton(action: AskVisorIntent()) {
        Label("Ask Visor", systemImage: "waveform.badge.mic")
      }
    }
    .displayName("Ask Visor")
    .description("Listens and answers out loud, with Sentinel in the Dynamic Island.")
  }
}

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
