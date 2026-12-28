import SwiftUI
import VisorKit

struct UpdatesSection: View {
  private struct Watched: Equatable {
    let offer: NewRelease.Offer?
    let running: Bool
  }

  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @Environment(\.openURL) private var openURL
  @State private var watchedUpdate = false
  let store: SettingsStore

  var body: some View {
    Section {
      if let release = app.dashboard?.newRelease {
        SettingsAction(title: release.title, detail: release.update ?? progress(of: release)) {
          if let offer = release.offer { UpdateButton(offer: offer) }

          Button(ReleaseCheckWords.shared.link) { openURL(release.url) }
        }
        .task(id: Watched(offer: release.offer, running: app.group.updates.running)) {
          if release.offer != nil { await app.group.updates.watch(seen: window.seen) }
        }
      }

      if watchedUpdate, app.dashboard?.newRelease?.offer == .one {
        UpdateBar(machine: app.group.updates.read?.machines.first)
      }

      Toggle(
        isOn: Binding(
          get: { store.value(.releaseCheck)?.bool != false },
          set: { on in
            Task {
              await store.save(
                app.queries, now: on ? [:] : [.releaseCheck: .bool(false)], remove: on ? [.releaseCheck] : [])
            }
          })
      ) {
        Text(ReleaseCheckWords.shared.label)
        Text(ReleaseCheckWords.shared.note)
      }
    } header: {
      Text("Updates")
    }
    .listRowBackground(Palette.panel)
    .onChange(of: app.group.updates.running, initial: true) { if $1 { watchedUpdate = true } }
  }

  private func progress(of release: NewRelease) -> String? {
    guard release.offer == .one, let read = app.group.updates.read, let own = read.machines.first else { return nil }

    return read.running || own.state == .failed ? own.note : nil
  }
}

struct UpdateButton: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @State private var starting = false
  let offer: NewRelease.Offer

  private var words: GroupUpdate.Words { GroupUpdate.words }
  private var running: Bool { app.group.updates.running }

  var body: some View {
    Button(running ? words.running : words.start(offer)) {
      starting = true

      if offer == .all { settings.page = "Instances" }

      Task {
        await app.startUpdate()
        starting = false
      }
    }
    .disabled(running || starting)
  }
}

extension AppModel {
  func startUpdate() async {
    do { try await group.updates.start() } catch {
      failure = "\(GroupUpdate.words.failed). \(error.localizedDescription)"
    }
  }
}
