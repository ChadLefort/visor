import SwiftUI
import VisorKit

struct HomeAssistantVoiceSection: View {
  @Environment(AppModel.self) private var app
  let settings: Connector.Settings
  @State private var setupCode: String?
  @State private var busy = false

  var body: some View {
    let on = settings.values["voiceKeySet"]?.bool == true
    let reachable = settings.values["address"]?.string != nil

    Section {
      if let setupCode { SetupCodeRow(code: setupCode) }

      Button(on ? "New setup code" : "Set up voice", systemImage: "key") {
        run {
          setupCode = await app.attempt("Couldn't make a voice setup code", ConnectorService.makeVoiceKey) ?? setupCode
        }
      }
      .disabled(!reachable)

      if on {
        Button("Turn off voice", systemImage: "mic.slash", role: .destructive) {
          run {
            if await app.attempt("Couldn't turn off voice", ConnectorService.removeVoiceKey) != nil { setupCode = nil }
          }
        }
      }
    } header: {
      Text("Voice")
    } footer: {
      Text(note(reachable: reachable))
    }
    .disabled(busy)
    .listRowBackground(Palette.panel)
  }

  private func note(reachable: Bool) -> String {
    if !reachable {
      return "Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach Visor."
    }

    return setupCode == nil
      ? "Each day's requests share one chat."
      : "Shown once. Paste it into Home Assistant's Visor integration, then pick Visor as a voice assistant's conversation agent."
  }

  private func run(_ change: @escaping () async -> Void) {
    busy = true

    Task {
      await change()
      await app.queries[ConnectorService.settings(.homeAssistant)].load()
      busy = false
    }
  }
}
