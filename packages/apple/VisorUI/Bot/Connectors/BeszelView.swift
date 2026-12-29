import SwiftUI
import VisorKit

struct BeszelView: View {
  @Environment(AppModel.self) private var app
  @State private var form = BeszelForm()

  var body: some View {
    SettingsList {
      if let saved = form.saved {
        BeszelStatusSection(saved: saved)
        connection(saved)

        if saved.url != nil {
          Section { BeszelDisconnectButton(form: form) }.listRowBackground(Palette.panel)
        }
      } else if form.read.loading {
        GhostSections(
          label: "Loading Beszel",
          sections: [
            GhostSection([.value("Status"), .value("Systems"), .value("Token good until")]),
            GhostSection("Address and API token", [.value("Address"), .value("Token")]),
          ])
      }
    }
    .pageTitle("Beszel")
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

  private func connection(_ saved: BeszelSettings) -> some View {
    Section {
      TextField("https://beszel.example.com", text: $form.draft.url)
        .keyboardKeys(.url)
        .textContentType(.URL)
        .verbatimInput()
      SecureField(saved.tokenSet ? "Saved. Type a new one to replace it." : "API token", text: $form.draft.token)
        .verbatimInput()
    } header: {
      Text("Address and API token")
    } footer: {
      Text(BeszelForm.tokenNote)
    }
    .listRowBackground(Palette.panel)
  }
}

struct BeszelDisconnectButton: View {
  @Environment(AppModel.self) private var app
  let form: BeszelForm
  @State private var asking = false

  var body: some View {
    Button("Disconnect", systemImage: "powerplug", role: .destructive) { asking = true }
      .confirmationDialog("Disconnect Beszel?", isPresented: $asking, titleVisibility: .visible) {
        Button("Disconnect", role: .destructive) { Task { await form.disconnect(app) } }
      } message: {
        Text("Visor forgets its address and token, and Servers stops showing readings.")
      }
  }
}

struct BeszelStatusSection: View {
  let saved: BeszelSettings

  var body: some View {
    Section {
      LabeledContent("Status", value: saved.connection.text)

      if let systems = saved.status?.systems {
        LabeledContent("Systems", value: "\(systems)")
      }

      if let expires = saved.expiresAt.flatMap(ISO8601.date) {
        LabeledContent("Token good until", value: expires.formatted(date: .abbreviated, time: .omitted))
      }

      if let error = saved.status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    }
    .listRowBackground(Palette.panel)
  }
}
