import SwiftUI
import VisorKit

struct NearbySection: View {
  @Environment(AppModel.self) private var app
  @State private var linking: NearbyInstance?

  private var nearby: Cached<[NearbyInstance]>? {
    app.homeClient.map { app.queries(for: $0)[SharingService.nearby] }
  }

  var body: some View {
    Section {
      if let found = nearby?.value {
        let unlinked = found.filter { !$0.linked }

        ForEach(unlinked) { row($0) }

        if found.isEmpty {
          Text(Linking.nearby.none)
          Text(Linking.nearby.noneHelp).foregroundStyle(Palette.muted)
        } else if unlinked.isEmpty {
          Text(Linking.nearby.allLinked).foregroundStyle(Palette.muted)
        }
      } else if let problem = nearby?.problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        GhostRows(label: "Looking for Visors nearby", count: 1)
      }
    } header: {
      Text(Linking.nearby.title)
    } footer: {
      Text(Linking.nearby.about)
    }
    .listRowBackground(Palette.panel)
    .task { await nearby?.watch() }
    .sheet(item: $linking) { OutgoingPairing(instance: $0) }
  }

  private func row(_ instance: NearbyInstance) -> some View {
    HStack(spacing: Space.md) {
      InstanceBadge(name: instance.name, icon: instance.icon, color: instance.color, size: 30)

      VStack(alignment: .leading, spacing: 2) {
        Text(instance.name).foregroundStyle(Palette.text)
        Text(instance.place).font(.system(size: 12.5)).foregroundStyle(Palette.muted).textSelection(.enabled)
      }

      Spacer(minLength: Space.md)

      Button(Linking.nearby.link) { linking = instance }
        .buttonStyle(BoardButtonStyle())
        .accessibilityLabel("\(Linking.nearby.link) \(instance.name)")
    }
  }
}

private struct OutgoingPairing: View {
  @Environment(AppModel.self) private var app
  let instance: NearbyInstance
  @State private var asked: PairingSide?
  @State private var problem: String?

  private var pairing: Cached<PairingView>? { app.homeClient.map { app.queries(for: $0)[Pairing.view] } }

  private var side: PairingSide? {
    guard let asked else { return nil }

    return pairing?.value?.outgoing.flatMap { $0.id == asked.id ? $0 : nil } ?? asked
  }

  var body: some View {
    PairingSheet(side: side, asked: true) {
      if let problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        HStack(spacing: Space.sm) {
          LoadingRing(size: .small)
          Text(Pairing.asking(instance.name))
        }
      }
    }
    .task {
      guard let client = app.homeClient else { return }

      do {
        let view = try await client.pair(with: instance)

        app.queries(for: client).set(Pairing.view, view)
        asked = view.outgoing
      } catch {
        problem = VisorError.reaching(client.host, failed: error)?.message
      }
    }
    .followsPairing(while: asked != nil)
  }
}
