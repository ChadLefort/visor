import AppKit
import SwiftUI
import VisorKit

struct PermissionsList: View {
  enum Layout { case rows, tiles }

  @Environment(AppModel.self) private var app
  @State private var model = PermissionsModel()
  var layout = Layout.rows

  var body: some View {
    let permissions = Permission.all(backendHere: backendHere)

    Group {
      switch layout {
      case .rows: rows(permissions)
      case .tiles: tiles(permissions)
      }
    }
    .task(id: app.server?.origin) { await model.refresh(permissions, client: app.homeClient) }
    .onDisappear { model.endGuide() }
    .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
      refresh(permissions)
    }
  }

  private func rows(_ permissions: [Permission]) -> some View {
    SettingsList {
      Section {
        ForEach(permissions) { row($0, of: permissions) }
      } header: {
        HStack {
          Text("All optional: Visor works without them.")
          Spacer(minLength: Space.md)
          Button("Check again", systemImage: "arrow.clockwise") { refresh(permissions) }
            .buttonStyle(BoardButtonStyle())
            .disabled(model.checking)
        }
      } footer: {
        Text(footer)
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func tiles(_ permissions: [Permission]) -> some View {
    VStack(alignment: .leading, spacing: Space.md) {
      LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.md), GridItem(.flexible())], spacing: Space.md) {
        ForEach(permissions) { permission in
          VStack(alignment: .leading, spacing: Space.xs) {
            HStack(spacing: Space.sm) {
              Image(systemName: permission.symbol).font(.system(size: 15)).foregroundStyle(Palette.muted)
                .frame(width: 20)

              Text(permission.name).font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
                .lineLimit(1)

              Spacer(minLength: Space.sm)

              if let state = model.states[permission.id] { StateBadge(state: state) }
            }

            HStack(spacing: Space.sm) {
              Text(permission.purpose).font(.desk(.caption)).foregroundStyle(Palette.dim)
                .fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)

              controls(permission, of: permissions, compact: true)
            }
            .padding(.leading, 20 + Space.sm)
          }
          .padding(.vertical, Space.md)
          .padding(.horizontal, Space.lg)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .boardCard()
        }
      }

      Text(footer).font(.desk(.caption)).foregroundStyle(Palette.dim).fixedSize(horizontal: false, vertical: true)
    }
  }

  private var backendHere: Bool { app.homeClient?.server.isLoopback == true }

  private var footer: String {
    if let problem = model.problem { return problem }

    return backendHere
      ? "“Can't confirm” doesn't always mean access is off. If macOS asks to restart Visor, choose Restart Backend in the Visor menu, since quitting leaves it running."
      : "Visor's backend runs on another computer, so its permissions are set there. These are the ones this Mac's app uses. After you turn on Screen Recording, reopen Visor to see it here."
  }

  private func refresh(_ permissions: [Permission]) {
    Task { await model.refresh(permissions, client: app.homeClient) }
  }

  private func row(_ permission: Permission, of permissions: [Permission]) -> some View {
    let state = model.states[permission.id]

    return LabeledContent {
      HStack(spacing: Space.sm) {
        if let state { StateBadge(state: state) }

        controls(permission, of: permissions, compact: false)
      }
    } label: {
      Label {
        Text(permission.name)
      } icon: {
        Image(systemName: permission.symbol).frame(width: 20)
      }
      Text(permission.purpose)
    }
  }
}

extension PermissionsList {
  @ViewBuilder
  fileprivate func controls(_ permission: Permission, of permissions: [Permission], compact: Bool) -> some View {
    let state = model.states[permission.id]

    if model.guided == permission.id {
      HStack(spacing: Space.xs) {
        LoadingRing(size: .small)
        Text(compact ? "Waiting" : "Waiting for System Settings").font(.desk(.caption)).foregroundStyle(Palette.dim)
      }
    } else if let state, state != .granted {
      Button(state == .notAsked ? "Allow…" : "Open System Settings") {
        Task { await model.turnOn(permission, of: permissions, client: app.homeClient) }
      }
      .buttonStyle(BoardButtonStyle(prominent: state == .notAsked))
      .help(
        state == .notAsked
          ? "macOS asks you to allow \(permission.name)" : "Opens \(permission.name) in System Settings")
    }
  }
}

private struct StateBadge: View {
  let state: PermissionState

  var body: some View {
    Text(words).font(.desk(.caption, weight: .semibold)).foregroundStyle(tone)
      .padding(.horizontal, Space.sm).frame(height: 24)
      .background(tone.opacity(0.14), in: .capsule)
  }

  private var words: String {
    switch state {
    case .granted: "On"
    case .off: "Off"
    case .notAsked: "Not asked yet"
    case .unknown: "Can't confirm"
    }
  }

  private var tone: Color {
    switch state {
    case .granted: Palette.green
    case .off, .notAsked: Palette.muted
    case .unknown: Palette.yellow
    }
  }
}
