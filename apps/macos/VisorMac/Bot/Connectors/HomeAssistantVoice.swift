import SwiftUI
import VisorKit

struct HomeAssistantVoice: View {
  @Environment(AppModel.self) private var app
  @Bindable var form: ConnectorForm
  @State private var setupCode: String?
  @State private var busy = false

  var body: some View {
    let saved = form.read.value?.values ?? [:]
    let on = saved["voiceKeySet"]?.bool == true
    let reachable = saved["address"]?.string != nil

    ConnectorPart("Voice") {
      note(
        "Talk to Visor through Home Assistant's voice assistants. Each day's requests share one chat, and Visor answers in a sentence or two."
      )

      if !reachable {
        note(
          "Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach Visor. Set a password in Settings first."
        )
      }

      MacModelField(
        model: Binding(
          get: { ChosenModel(form.draft?.choices["model"]) }, set: { form.draft?.choices["model"] = $0?.json }),
        fast: Binding(
          get: { form.draft?.choices["fast"]?.bool == true }, set: { form.draft?.choices["fast"] = .bool($0) }),
        purpose: "For Home Assistant chats",
        chosen: "Home Assistant chats start on this model. Saving moves today's chat to it too.",
        fallback: "Home Assistant chats use your default model.")

      if let setupCode { setup(setupCode) }

      HStack(spacing: Space.xs) {
        Button(on ? "New setup code" : "Set up voice") { Task { await make() } }
          .buttonStyle(BoardButtonStyle(prominent: !on))
          .disabled(!reachable)

        if on {
          Button("Turn off voice", role: .destructive) { Task { await remove() } }.buttonStyle(BoardButtonStyle())
        }
      }
      .disabled(busy)
    }

    if form.draft?.choices["voicePe"] != nil {
      VoicePeRing(
        ring: Binding(
          get: { form.draft?.choices["voicePe"]?.object ?? [:] },
          set: { form.draft?.choices["voicePe"] = .object($0) })
      )
      .disabled(saved["tokenSet"]?.bool != true)
    }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.system(size: 13)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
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
        .font(.system(size: 13)).foregroundStyle(Palette.muted)
      }
    }
  }

  private static let steps: [LocalizedStringKey] = [
    "Copy `apps/home-assistant/custom_components/visor` from Visor's repository into Home Assistant's `custom_components` directory, or run `bun run home-assistant:copy -- host:/path/to/config` from a checkout. Then restart Home Assistant.",
    "In Home Assistant, open Settings, Devices & services, Add integration, and choose Visor.",
    "Paste the setup code.",
    "In Settings, Voice assistants, pick Visor as an assistant's conversation agent.",
  ]

  private func make() async {
    busy = true
    defer { busy = false }

    if let code = await app.attempt("Couldn't make a voice setup code", { try await $0.makeVoiceKey() }) {
      setupCode = code
      await form.load(app)
    }
  }

  private func remove() async {
    busy = true
    defer { busy = false }

    if await app.attempt("Couldn't turn off voice", { try await $0.removeVoiceKey() }) != nil {
      setupCode = nil
      await form.load(app)
    }
  }
}

private struct VoicePeRing: View {
  @Binding var ring: [String: JSONValue]

  var body: some View {
    let on = ring["enabled"]?.bool == true

    ConnectorPart("Voice PE light ring") {
      Toggle(isOn: Binding(get: { on }, set: { ring["enabled"] = .bool($0) })) {
        Text("Match the theme")
        Text("Each Home Assistant Voice PE lights its ring in your theme's accent when it hears you.")
      }

      Group {
        LabeledContent("While idle") {
          DeskSegments(
            label: "While idle",
            selection: Binding(get: { ring["idle"]?.string ?? "off" }, set: { ring["idle"] = .string($0) }),
            choices: [("off", "Off"), ("glow", "Glow")])
        }

        LabeledContent {
          NumberStepper(
            "Brightness",
            value: Binding(
              get: { ring["brightness"]?.number.map(Int.init) ?? 0 }, set: { ring["brightness"] = .number(Double($0)) }),
            in: 1...100, unit: "%")
        } label: {
          Text("Brightness")
          Text("The glow and the voice animations both use it.")
        }
      }
      .disabled(!on)
      .opacity(on ? 1 : 0.55)
    }
  }
}

private struct ConnectorPart<Content: View>: View {
  let title: String
  @ViewBuilder let content: Content

  init(_ title: String, @ViewBuilder content: () -> Content) {
    self.title = title
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      Text(title).font(.system(size: 14.5, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
      content
    }
  }
}
