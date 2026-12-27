import SwiftUI
import VisorKit

struct HomeAssistantVoice: View {
  @Environment(AppModel.self) private var app
  let settings: Connector.Settings
  @State private var hadVoice: Bool
  @State private var setupCode: String?
  @State private var turning: Bool?

  init(settings: Connector.Settings) {
    self.settings = settings
    _hadVoice = State(initialValue: settings.values["voiceKeySet"]?.bool == true)
  }

  private var unset: Bool { settings.connection.state == .off }

  var body: some View {
    if !unset || hadVoice { voice }
  }

  private var voice: some View {
    let on = turning ?? (settings.values["voiceKeySet"]?.bool == true)
    let reachable = settings.values["address"]?.string != nil

    return VStack(alignment: .leading, spacing: Space.md) {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Toggle(isOn: Binding(get: { on }, set: { $0 ? make() : remove() })) {
        Text("Voice")
        Text("Home Assistant's voice assistants answer with Visor. Each day's requests share one chat.")
          .fixedSize(horizontal: false, vertical: true)
      }
      .disabled(turning != nil || (!on && !reachable))

      if !reachable {
        note(
          "Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach Visor. Set a password in Settings first."
        )
      }

      if let setupCode { setup(setupCode) }

      if on {
        if settings.values["url"]?.string != nil {
          MacModelField(
            model: Binding(
              get: { ChosenModel(settings.values["model"]) },
              set: { change(["model": $0?.json ?? .null], "Couldn't change the voice model") }),
            fast: Binding(
              get: { settings.values["fast"]?.bool == true },
              set: { change(["fast": .bool($0)], "Couldn't change fast mode") }),
            purpose: "For Home Assistant chats",
            chosen: "Home Assistant chats start on this model. Changing it moves today's chat to it too.",
            fallback: "Home Assistant chats use your default model.")
        }

        Button("New setup code", action: make).buttonStyle(BoardButtonStyle())
          .disabled(turning != nil || !reachable)
      }

      if !unset, let ring = settings.values["voicePe"]?.object {
        VoicePeRing(ring: ring) {
          change(["voicePe": .object(ring.merging($0) { _, next in next })], "Couldn't change the light ring")
        }
      }
    }
    .toggleStyle(SettingsRowSwitch())
    .labeledContentStyle(SettingsRowLabeled())
  }

  private func change(_ update: [String: JSONValue], _ failed: String) {
    Task { await app.attempt(failed, ConnectorService.change(.homeAssistant, settings, update)) }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.desk(.body)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
  }

  private func setup(_ code: String) -> some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      SetupCodeRow(code: code)
      note(
        "It's shown once. It holds Visor's address, a key for Home Assistant and the certificate to trust.")

      ForEach(Array(Self.steps.enumerated()), id: \.offset) { index, step in
        HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
          Text("\(index + 1).").monospacedDigit()
          Text(step).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
        }
        .font(.desk(.body)).foregroundStyle(Palette.muted)
      }
    }
  }

  private static let steps: [LocalizedStringKey] = [
    "Copy `apps/home-assistant/custom_components/visor` from Visor's repository into Home Assistant's `custom_components` directory, or run `bun run home-assistant:copy -- host:/path/to/config` from a checkout. Then restart Home Assistant.",
    "In Home Assistant, open Settings, Devices & services, Add integration, and choose Visor.",
    "Paste the setup code.",
    "In Settings, Voice assistants, pick Visor as an assistant's conversation agent.",
  ]

  private func make() {
    turning = true

    Task {
      setupCode = await app.attempt("Couldn't make a voice setup code", ConnectorService.makeVoiceKey) ?? setupCode
      await settle()
    }
  }

  private func remove() {
    turning = false

    Task {
      if await app.attempt("Couldn't turn off voice", ConnectorService.removeVoiceKey) != nil { setupCode = nil }

      await settle()
    }
  }

  private func settle() async {
    await app.read(.homeAssistant).load()
    turning = nil
  }
}

private struct VoicePeRing: View {
  let ring: [String: JSONValue]
  let change: ([String: JSONValue]) -> Void

  var body: some View {
    let on = ring["enabled"]?.bool == true

    Rectangle().fill(Palette.borderSubtle).frame(height: 1)

    Toggle(isOn: Binding(get: { on }, set: { change(["enabled": .bool($0)]) })) {
      Text("Voice PE light ring")
      Text("Each Home Assistant Voice PE lights its ring in your theme's accent when it hears you.")
        .fixedSize(horizontal: false, vertical: true)
    }

    if on {
      LabeledContent("While idle") {
        DeskSegments(
          label: "While idle",
          selection: Binding(get: { ring["idle"]?.string ?? "off" }, set: { change(["idle": .string($0)]) }),
          choices: [("off", "Off"), ("glow", "Glow")])
      }

      LabeledContent {
        NumberStepper(
          "Brightness",
          value: Binding(
            get: { ring["brightness"]?.integer ?? 0 }, set: { change(["brightness": .number(Double($0))]) }),
          in: 1...100, unit: "%")
      } label: {
        Text("Brightness")
        Text("The glow and the voice animations both use it.")
      }
    }
  }
}
