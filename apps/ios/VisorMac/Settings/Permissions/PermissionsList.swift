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
    #if DEBUG
      .showsForCapture("permissionGuide", ready: !model.states.isEmpty) {
        if let off = permissions.first(where: { $0.addByHand && model.states[$0.id] != .granted }) {
          Task { await model.turnOn(off, of: permissions, client: app.homeClient) }
        }
      }
    #endif
  }

  private func rows(_ permissions: [Permission]) -> some View {
    SettingsList {
      Section {
        ForEach(permissions) { row($0, of: permissions) }

        Button("Check Again", systemImage: "arrow.clockwise") { refresh(permissions) }.disabled(model.checking)
      } header: {
        Text("This Mac")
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

              Text(permission.name).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
                .lineLimit(1)

              Spacer(minLength: Space.sm)

              if let state = model.states[permission.id] { StateBadge(state: state) }
            }

            HStack(spacing: Space.sm) {
              Text(permission.purpose).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)

              controls(permission, of: permissions, compact: true)
            }
            .padding(.leading, 28)
          }
          .padding(.vertical, Space.md)
          .padding(.horizontal, Space.lg)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
          .boardCard()
        }
      }

      Text(footer).font(.system(size: 12.5)).foregroundStyle(Palette.dim).fixedSize(horizontal: false, vertical: true)
    }
  }

  private var backendHere: Bool { app.homeClient?.server.isLoopback == true }

  private var footer: String {
    if let problem = model.problem { return problem }

    return backendHere
      ? "A missing check doesn't always mean access is off. If macOS asks to restart Visor, restart its backend in Settings, Instances, since quitting leaves it running."
      : "Visor's backend runs on another computer, so its permissions are set there. These are the ones this Mac's app uses."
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
        Text(compact ? "Waiting" : "Waiting for System Settings").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      }
    } else if let state, state != .granted {
      Button(state == .notAsked ? "Allow…" : compact ? "Open Settings" : "Open System Settings") {
        Task { await model.turnOn(permission, of: permissions, client: app.homeClient) }
      }
      .buttonStyle(BoardButtonStyle(prominent: state == .notAsked))
      .help("Opens \(permission.name) in System Settings")
    }
  }
}

private struct StateBadge: View {
  let state: PermissionState

  var body: some View {
    Text(words).font(.system(size: 12, weight: .semibold)).foregroundStyle(tone)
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
    case .off: Palette.red
    case .notAsked: Palette.muted
    case .unknown: Palette.yellow
    }
  }
}
