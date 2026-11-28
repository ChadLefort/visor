import AppIntents
import SwiftUI
import VisorKit
import WidgetKit

struct TalkToVisorControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "visor.talk") {
      ControlWidgetButton(action: TalkToVisorIntent()) {
        Label("Talk to Visor", systemImage: "waveform")
      }
    }
    .displayName("Talk to Visor")
    .description("Opens voice mode and starts listening.")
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
    .description("Listens and answers out loud, with Visor in the Dynamic Island.")
  }
}

nonisolated struct NeedsCountProvider: ControlValueProvider {
  var previewValue: Int { 3 }

  func currentValue() async throws -> Int {
    await SnapshotProvider.freshSnapshot().needCount
  }
}

struct NeedsYouControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: AppGroup.needsControlKind, provider: NeedsCountProvider()) { count in
      ControlWidgetButton(action: OpenNeedsYouIntent()) {
        Label(
          count == 0 ? "All clear" : "\(count) waiting",
          systemImage: count == 0 ? "tray" : "tray.full.fill"
        )
      }
    }
    .displayName("Needs you")
    .description("Shows how many items wait on you and opens Needs you.")
  }
}

struct NewChatControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "visor.new-chat") {
      ControlWidgetButton(action: OpenNewChatIntent()) {
        Label("New chat", systemImage: "plus.bubble")
      }
    }
    .displayName("New chat")
    .description("Opens Visor to start a new chat.")
  }
}
