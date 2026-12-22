import SwiftUI
import VisorKit

struct LinkedGroupSection: View {
  nonisolated private enum Ask: Hashable, Identifiable, Sendable {
    case one(LinkMember)
    case all

    var id: Self { self }
  }

  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let link: LinkView
  @State private var asking: Ask?
  @State private var changing = false
  @State private var syncing: [LinkView.Sync.Key: Bool] = [:]

  private var backends: BackendRestarts { app.group.backends }
  private var restarting: BackendRestart.Words { BackendRestart.words }
  private var words: Linking.Words { Linking.words }

  var body: some View {
    let notes = backends.notes(for: link.members)
    let restartable = backends.restartable(link.members)

    Section {
      ForEach(link.members) { member in
        row(member, note: notes?[member.url], canRestart: notes != nil && restartable.contains(member.url))
      }

      if let problem = backends.read.problem {
        SettingsAction(title: words.backendsFailed, detail: problem) {
          Button("Try again") { Task { await backends.load() } }
        }
      }

      LinkInviteRow(title: words.invite, address: link.selfURL ?? "")

      if notes != nil {
        SettingsAction(title: backends.pending ? restarting.restartingAll : restarting.restartAll) {
          Button("Restart…") { asking = .all }.disabled(backends.pending || !backends.anyAvailable)
        }
      }
    } header: {
      Text(words.title)
    } footer: {
      Text(words.about)
    }
    .listRowBackground(Palette.panel)
    .task { await backends.watch(seen: window.seen) }
    .confirmationDialog(title, isPresented: $asking.shown(), titleVisibility: .visible, presenting: asking) { ask in
      switch ask {
      case .one(let member): Button(restarting.restartOne) { backends.restart([member.url], last: link.selfURL) }
      case .all: Button(restarting.restartAll) { backends.restart(link.members.map(\.url), last: link.selfURL) }
      }
    } message: { ask in
      Text(ask == .all ? "\(restarting.confirmBody)\n\n\(restarting.confirmAllNote)" : restarting.confirmBody)
    }

    if let sync = link.sync {
      Section {
        ForEach(Linking.sync.switches) { item in
          Toggle(
            item.label,
            isOn: Binding {
              syncing[item.key] ?? sync[item.key]
            } set: {
              turn(item, $0)
            }
          )
          .disabled(syncing[item.key] != nil)
        }
      } footer: {
        Text(Linking.sync.note)
      }
      .listRowBackground(Palette.panel)
    }
  }

  private var title: String {
    switch asking {
    case .one(let member): restarting.confirm(member.name)
    case .all, nil: restarting.confirmAll
    }
  }

  private func row(_ member: LinkMember, note: String?, canRestart: Bool) -> some View {
    let leads = member.url == link.leaderURL
    let here = member.url == link.selfURL
    let said = [here ? words.here : nil, leads ? words.leads : nil, note].compactMap(\.self)

    return HStack(spacing: Space.md) {
      InstanceBadge(instance: member, size: 30)

      VStack(alignment: .leading, spacing: 2) {
        Text(member.name).foregroundStyle(Palette.text).lineLimit(1)
        Text(said.joined(separator: " · ")).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      }

      Spacer(minLength: Space.md)

      HStack(spacing: Space.xs) {
        if note != nil {
          Button(restarting.restartOne) { asking = .one(member) }
            .disabled(!canRestart)
            .accessibilityLabel("\(restarting.restartOne) on \(member.name)")
        }

        if !leads {
          Button(words.lead) { change(words.leadFailed(member.name)) { try await $0.leadLink(member) } }
        }

        if !leads || link.members.count == 1 {
          Button(here ? words.leave : words.remove, role: .destructive) {
            change(here ? words.leaveFailed : words.removeFailed(member.name)) { try await $0.removeFromLink(member) }
          }
        }
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(changing || backends.pending)
      .fixedSize()
    }
    .accessibilityElement(children: .contain)
  }

  private func change(_ failed: String, _ send: @escaping (VisorClient) async throws -> Void) {
    guard let client = app.homeClient else { return }

    changing = true
    Task {
      await app.attempt(failed, on: client, send)
      await app.group.load()
      app.queries(for: client).invalidate(SharingService.view.key)
      changing = false
    }
  }

  private func turn(_ item: Linking.SyncSwitches.Item, _ on: Bool) {
    guard let client = app.homeClient else { return }

    syncing[item.key] = on
    Task {
      await app.attempt("Couldn't turn \(on ? "on" : "off") \(item.what)", on: client) {
        try await $0.syncLink(item.key, on)
      }
      await app.group.load()
      syncing[item.key] = nil
    }
  }
}

struct LinkInviteRow: View {
  @Environment(AppModel.self) private var app
  let title: String
  let address: String
  @State private var code: String?
  @State private var making = false

  var body: some View {
    SettingsAction(title: title, detail: code == nil ? nil : Linking.words.inviteHelp) {
      if let code {
        Text(code).font(.mono(12.5)).lineLimit(1).truncationMode(.middle).frame(maxWidth: 220)
          .textSelection(.enabled)
        Button("Copy code", systemImage: "doc.on.doc") { Clipboard.copy(code) }
      } else {
        Button("Make an invite code", action: make).disabled(making || address.isEmpty)
      }
    }
  }

  private func make() {
    guard let client = app.homeClient else { return }

    making = true
    Task {
      code = await app.attempt(Linking.words.inviteFailed, on: client) { try await $0.inviteToLink(origin: address) }
      making = false
    }
  }
}
