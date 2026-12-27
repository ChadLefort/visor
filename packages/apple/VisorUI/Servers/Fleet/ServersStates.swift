import SwiftUI
import VisorKit

struct ServersReadLine: View {
  let base: String
  let readAt: String?

  init(_ overview: ServersOverview) {
    let count = overview.systems.count

    base = "\(count) \(count == 1 ? "system" : "systems") from Beszel"
    readAt = overview.readAt
  }

  init(_ fleet: ContainersOverview) {
    let count = fleet.containers.count
    let hosts = fleet.hosts.count

    base = "\(count) \(count == 1 ? "container" : "containers") across \(hosts) \(hosts == 1 ? "system" : "systems")"
    readAt = fleet.readAt
  }

  var body: some View {
    if let updated = readAt.flatMap(ISO8601.date) {
      HStack(spacing: 4) {
        Text("\(base) · updated")
        Text(updated, style: .relative)
        Text("ago")
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
      .textCase(nil)
    } else {
      Text(base).font(.caption).foregroundStyle(Palette.dim).textCase(nil)
    }
  }
}

extension ContainersOverview {
  var hosts: [ContainerSystemRef] { systems.filter { system in containers.contains { $0.systemId == system.id } } }
}

struct StaleReadings: View {
  let error: String
  let retry: () async -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      Image(systemName: "exclamationmark.triangle.fill")
        .foregroundStyle(Palette.yellow)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 6) {
        Text("\(error) These are its last readings.")
          .font(.footnote)
          .foregroundStyle(Palette.text)
        Button("Retry") { Task { await retry() } }
          .font(.footnote.weight(.medium))
      }
    }
    .padding(.vertical, 2)
  }
}

struct NoSystems: View {
  @Environment(\.openURL) private var openURL
  let overview: ServersOverview

  var body: some View {
    if let error = overview.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "server.rack")
      } description: {
        Text(error)
      } actions: {
        NavigationLink("Open Beszel Settings") {
          BeszelView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
        }
        .serversButton(prominent: true)
      }
    } else if !overview.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "server.rack")
      } description: {
        Text("Add your Beszel hub and an API token in Beszel settings, and its systems show here.")
      } actions: {
        NavigationLink("Connect Beszel") { BeszelView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard() }
          .serversButton(prominent: true)
      }
    } else {
      ContentUnavailableView {
        Label("No systems yet", systemImage: "server.rack")
      } description: {
        Text("Beszel is connected but has no systems. Add an agent in Beszel and it shows here.")
      } actions: {
        if let url = overview.url.flatMap(URL.init(string:)) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
            .serversButton()
        }
      }
    }
  }
}

struct NoContainers: View {
  @Environment(\.openURL) private var openURL
  let fleet: ContainersOverview

  var body: some View {
    if let error = fleet.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "shippingbox")
      } description: {
        Text(error)
      } actions: {
        NavigationLink("Open Beszel Settings") {
          BeszelView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
        }
        .serversButton(prominent: true)
      }
    } else if !fleet.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "shippingbox")
      } description: {
        Text("Add your Beszel hub and an API token in Beszel settings, and its containers show here.")
      } actions: {
        NavigationLink("Connect Beszel") { BeszelView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard() }
          .serversButton(prominent: true)
      }
    } else {
      ContentUnavailableView {
        Label("No containers yet", systemImage: "shippingbox")
      } description: {
        Text("Beszel reports no containers across your systems right now.")
      } actions: {
        if let url = fleet.url.flatMap(URL.init(string:)) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
            .serversButton()
        }
      }
    }
  }
}

extension View {
  @ViewBuilder func serversButton(prominent: Bool = false) -> some View {
    #if canImport(UIKit)
      if prominent { buttonStyle(.borderedProminent) } else { buttonStyle(.bordered) }
    #else
      buttonStyle(BoardButtonStyle(prominent: prominent))
    #endif
  }
}
