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
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var connecting = false

  var body: some View {
    states.connectsBeszel($connecting)
  }

  @ViewBuilder private var states: some View {
    if let error = overview.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "server.rack")
      } description: {
        Text(error)
      } actions: {
        BeszelButton(title: "Check Beszel", connecting: $connecting)
      }
    } else if !overview.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "server.rack")
      } description: {
        Text("Add your Beszel hub and an API token, and its systems show here.")
      } actions: {
        BeszelButton(title: "Connect Beszel", connecting: $connecting)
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

private struct BeszelButton: View {
  let title: String
  @Binding var connecting: Bool

  var body: some View {
    #if canImport(UIKit)
      NavigationLink(title) {
        ConnectorView(connector: .beszel).toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
      }
      .serversButton(prominent: true)
    #else
      Button(title) { connecting = true }.serversButton(prominent: true)
    #endif
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI closes a sheet with the view that shows it
  /// Held above the page's states, so a login Beszel refuses leaves the sheet open on the reason.
  @ViewBuilder fileprivate func connectsBeszel(_ connecting: Binding<Bool>) -> some View {
    #if canImport(UIKit)
      self
    #else
      sheet(isPresented: connecting) { ConnectorSheet(connector: .beszel) }
    #endif
  }
}

struct NoContainers: View {
  @Environment(\.openURL) private var openURL
  let fleet: ContainersOverview
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var connecting = false

  var body: some View {
    states.connectsBeszel($connecting)
  }

  @ViewBuilder private var states: some View {
    if let error = fleet.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "shippingbox")
      } description: {
        Text(error)
      } actions: {
        BeszelButton(title: "Check Beszel", connecting: $connecting)
      }
    } else if !fleet.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "shippingbox")
      } description: {
        Text("Add your Beszel hub and an API token, and its containers show here.")
      } actions: {
        BeszelButton(title: "Connect Beszel", connecting: $connecting)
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
