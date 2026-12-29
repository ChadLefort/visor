import SwiftUI
import VisorKit

struct HomeAssistantView: View {
  @Environment(AppModel.self) private var app
  @State private var form = HomeAssistantForm()

  var body: some View {
    SettingsList {
      if let saved = form.saved {
        HomeAssistantStatusSection(saved: saved)
        connection(saved)
        HomeAssistantVoiceSection(saved: saved, form: form)
      } else if form.read.loading {
        GhostSections(
          label: "Loading Home Assistant",
          sections: [
            GhostSection([.value("Status"), .value("Version"), .value("Voice")]),
            GhostSection("Address and access token", [.value("Address"), .value("Token")]),
            GhostSection("Voice", [.step]),
          ])
      }
    }
    .pageTitle("Home Assistant")
    .overlay { ResourceStatus(resource: form.read, failure: "Couldn't load", ghosted: true) }
    .disabled(form.busy)
    .pinnedBar(.bottom, inset: false) {
      if form.changes > 0 {
        SaveBar(count: form.changes, canSave: form.canSave, discard: form.reset) { await form.save(app) }
      }
    }
    .task { await form.load(app) }
    .ringRefreshable { await form.load(app) }
  }

  private func connection(_ saved: HomeAssistant) -> some View {
    Section {
      TextField("http://homeassistant.local:8123", text: $form.draft.url)
        .keyboardKeys(.url)
        .textContentType(.URL)
        .verbatimInput()
      SecureField(
        saved.tokenSet ? "Saved. Type a new one to replace it." : "Long-lived access token", text: $form.draft.token
      )
      .verbatimInput()
    } header: {
      Text("Address and access token")
    } footer: {
      Text(form.tokenNote)
    }
    .listRowBackground(Palette.panel)
  }
}

struct HomeAssistantStatusSection: View {
  let saved: HomeAssistant

  var body: some View {
    Section {
      LabeledContent("Status", value: saved.connection.text)

      if saved.tokenSet {
        if let version = saved.status?.version { LabeledContent("Version", value: version) }
        LabeledContent("Voice", value: saved.voiceKeySet ? "On" : "Off")
      }

      if let error = saved.status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    }
    .listRowBackground(Palette.panel)
  }
}

struct HomeAssistantVoiceSection: View {
  @Environment(AppModel.self) private var app
  let saved: HomeAssistant
  let form: HomeAssistantForm

  var body: some View {
    Section {
      if let setupCode = form.setupCode { SetupCodeRow(code: setupCode) }

      Button(saved.voiceKeySet ? "New setup code" : "Set up voice", systemImage: "key") {
        Task { await form.createVoiceKey(app) }
      }
      .disabled(form.busy || saved.address == nil)

      if saved.voiceKeySet {
        Button("Turn off voice", systemImage: "mic.slash", role: .destructive) {
          Task { await form.removeVoiceKey(app) }
        }
        .disabled(form.busy)
      }
    } header: {
      Text("Voice")
    } footer: {
      Text(form.voiceNote)
    }
    .listRowBackground(Palette.panel)
  }
}
