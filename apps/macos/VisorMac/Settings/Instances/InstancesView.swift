import SwiftUI
import VisorKit

struct InstancesView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let store: SettingsStore
  @State private var name = ""
  @State private var addingPhone = false

  private var sharing: Cached<SharingView>? { app.homeClient.map { app.queries(for: $0)[SharingService.view] } }

  var body: some View {
    SettingsList {
      InstanceNameSection(store: store, machine: sharing?.value?.name ?? "")

      if let shown = sharing?.value {
        if let change = shown.authorityChange { authority(change) }

        network(shown)
      } else if let problem = sharing?.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Loading sharing",
          sections: [
            GhostSection(
              "On this network",
              [
                .toggle("Share on this network"), .value("Status"), .value("Address"), .button("Name on the network"),
                .button("Phones"),
              ])
          ])
      }

      if sharing?.value?.available == true { NearbySection() }

      if let link = app.group.link {
        if link.linked { LinkedGroupSection(link: link) } else { LinkStartSection(shared: sharing?.value?.url) }
      }

      VmInstancesSection(store: store)
    }
    .sheet(isPresented: $addingPhone) { AddPhoneSheet() }
    .task { await app.queries[VmsService.tools].load() }
    .task { await sharing?.watch(seen: window.seen) }
    .task(id: sharing?.value?.state) {
      if sharing?.value?.state == "starting" { await sharing?.poll(every: .seconds(2), while: true, seen: window.seen) }
    }
    .onChange(of: sharing?.value?.name, initial: true) { name = $1 ?? "" }
  }

  private func network(_ shown: SharingView) -> some View {
    Section {
      Toggle("Share on this network", isOn: Binding(get: { shown.enabled }, set: share)).disabled(!shown.available)

      LabeledContent("Status", value: Self.state(shown.state))

      if let url = shown.url { LabeledContent("Address") { Text(url).textSelection(.enabled) } }

      if shown.state == "advertising", let fingerprint = shown.fingerprint {
        LabeledContent("Certificate") { Text(fingerprint).font(.mono(.body)).textSelection(.enabled) }
      }

      if shown.ownsCertificate {
        LabeledContent("Name on the network") { Text(shown.hostname).textSelection(.enabled) }
      } else {
        LabeledContent("Name on the network") {
          TextField("Name", text: $name, prompt: Text(shown.hostname))
            .labelsHidden()
            .boardField()
            .frame(width: 260)
            .onSubmit(rename)
            .disabled(shown.nameLocked != nil)
        }
      }

      SettingsAction(title: "Phones", value: "\(shown.phones)") {
        Button("Add a phone…") { addingPhone = true }
          .disabled(!shown.enabled || shown.certificate != "visor")
      }
    } header: {
      Text("On this network")
    } footer: {
      Text(footer(shown)).foregroundStyle(shown.problem == nil ? Palette.muted : Palette.red)
    }
    .listRowBackground(Palette.panel)
  }

  private func footer(_ shown: SharingView) -> String {
    if let problem = shown.problem { return problem }

    if !shown.available { return "Sharing needs Visor running on this computer's network." }

    if shown.ownsCertificate { return Sentences.shared.sharing.ownCertificate }

    if let locked = shown.nameLocked { return locked }

    return
      "Phones and other Visors on this network reach Visor at its address. Adding a phone needs Visor's own certificates."
  }

  private func authority(_ change: AuthorityChange) -> some View {
    Section {
      Text(change.changed).textSelection(.enabled)
      Text(change.check).foregroundStyle(Palette.muted)

      Button(Sentences.shared.sharing.authority.take) { take(change) }
        .buttonStyle(BoardButtonStyle(prominent: true))
    } header: {
      Label("New certificates", systemImage: "exclamationmark.shield").foregroundStyle(Palette.yellow)
    }
    .listRowBackground(Palette.panel)
  }

  private func take(_ change: AuthorityChange) {
    guard let client = app.homeClient else { return }

    Task {
      if let next = await app.attempt(
        "Couldn't take the group's new certificates", on: client, { try await $0.confirm(change) })
      {
        app.queries(for: client).set(SharingService.view, next)
      }
    }
  }

  private func share(_ on: Bool) {
    guard let client = app.homeClient else { return }

    Task {
      if let next = await app.attempt(
        on ? "Couldn't share Visor" : "Couldn't stop sharing", on: client, { try await $0.share(on) })
      {
        app.queries(for: client).set(SharingService.view, next)
      }
    }
  }

  private func rename() {
    let typed = name.trimmingCharacters(in: .whitespaces)

    guard let client = app.homeClient, !typed.isEmpty, typed != sharing?.value?.name else { return }

    Task {
      if let next = await app.attempt(
        "Couldn't rename Visor on the network", on: client, { try await $0.renameOnNetwork(typed) })
      {
        app.queries(for: client).set(SharingService.view, next)
      } else {
        name = sharing?.value?.name ?? ""
      }
    }
  }

  private static func state(_ state: String) -> String {
    switch state {
    case "advertising": "Sharing"
    case "starting": "Starting…"
    case "failed": "Couldn't start"
    case "closed": "Stopped"
    default: "Off"
    }
  }
}
