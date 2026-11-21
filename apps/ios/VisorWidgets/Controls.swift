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

/// Ask Visor without opening the app, for the Action button: Sentinel listens in the Dynamic Island.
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
