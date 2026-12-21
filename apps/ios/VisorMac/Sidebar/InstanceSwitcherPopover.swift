import SwiftUI
import VisorKit

struct InstanceSwitcherPopover: View {
  private static let width: CGFloat = 340
  private static let maxListHeight: CGFloat = 380

  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @Environment(VimFocus.self) private var vimFocus
  let members: [LinkMember]
  let shown: LinkMember
  let close: () -> Void
  @State private var highlighted: InstanceRowID?

  var body: some View {
    let rows = InstanceRowModel.all(members: members, shown: shown, app: app)
    let navigable = rows.filter { !$0.isDisabled }.map(\.rowID) + [.manage]

    VStack(alignment: .leading, spacing: 0) {
      PopoverHeading("Instances", note: "\(rows.count)")
        .padding(.horizontal, Space.xs)
        .padding(.top, Space.xs)
        .padding(.bottom, Space.xxs)

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      ScrollViewReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: 0) {
            ForEach(rows) { row in
              InstanceSwitcherRow(row: row, highlighted: highlighted == row.rowID) {
                pick(row.member)
              }
              .id(row.id)
            }
          }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: Self.maxListHeight)
        .fixedSize(horizontal: false, vertical: true)
        .scrollEdgeFades()
        .onChange(of: highlighted) { _, target in
          guard case .instance(let url)? = target else { return }

          withAnimation(DeskMotion.hover) { proxy.scrollTo(url, anchor: .center) }
        }
      }

      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

      footer
    }
    .frame(width: Self.width)
    .background(PopoverSurface.fill)
    .vimArea(.popover, dims: false)
    .popoverKeys(
      navigable, highlighted: $highlighted, vim: true, close: close,
      choose: { target in
        switch target {
        case .instance(let url):
          if let row = rows.first(where: { $0.member.url == url && !$0.isDisabled }) { pick(row.member) }
        case .manage:
          manageInstances()
        }
      })
  }

  private var footer: some View {
    let active = highlighted == .manage

    return Button(action: manageInstances) {
      HStack(spacing: Space.xs) {
        Image(systemName: "gearshape")
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.accent)
        Text("Manage instances…")
          .font(.system(size: 13, weight: .medium))
          .foregroundStyle(Palette.accent)
        Spacer(minLength: 0)
        Image(systemName: "chevron.right")
          .font(.system(size: 11, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, Space.md)
      .frame(height: 40)
      .rowHighlight(chosen: active, focused: active && vimFocus.showsRing)
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("manage-instances")
  }

  private func pick(_ member: LinkMember) {
    close()

    guard member.url != shown.url else { return }

    Task { await app.switchTo(member) }
  }

  private func manageInstances() {
    close()
    settings.page = "Instances"
    app.showSettings()
  }
}

private enum InstanceRowID: Hashable {
  case instance(String)
  case manage
}

enum InstanceStatus: Equatable {
  case connected
  case online
  case connecting(String)
  case stopped
  case offline(lastSeen: Date?)
  case error(String)

  var isOffline: Bool {
    switch self {
    case .offline, .stopped: true
    default: false
    }
  }

  var dotColor: Color {
    switch self {
    case .connected, .online: Palette.green
    case .connecting: Palette.yellow
    case .offline, .stopped: Palette.dim
    case .error: Palette.red
    }
  }

  var label: String {
    switch self {
    case .connected: "Connected"
    case .online: "Online"
    case .connecting(let text): text
    case .stopped: "Stopped"
    case .offline: "Offline"
    case .error: "Error"
    }
  }

  var summary: String { errorMessage ?? label }

  var lastSeenText: String? {
    guard case .offline(let date?) = self else { return nil }

    return "Last seen \(date.compactAgo)"
  }

  var errorMessage: String? {
    guard case .error(let message) = self else { return nil }

    return message
  }

  var spoken: String {
    switch self {
    case .connected: "Connected"
    case .online: "Online"
    case .connecting(let text): text
    case .stopped: "Stopped"
    case .offline(let date?): "Offline, last seen \(date.compactAgo)"
    case .offline(nil): "Offline"
    case .error(let message): "Error, \(message)"
    }
  }

  static func current(_ app: AppModel) -> InstanceStatus {
    if app.viewing == nil {
      switch app.localBackend.phase {
      case .starting: return .connecting("Starting…")
      case .restarting: return .connecting("Restarting…")
      case .stopping: return .connecting("Stopping…")
      case .stopped: return .stopped
      case .idle: break
      }
    }

    if let problem = app.live.problem { return .error(problem) }

    switch app.live.status {
    case .connected:
      return .connected
    case .connecting:
      return .connecting("Connecting")
    case .failing(let trouble):
      if app.connectivity.offline || trouble.problem.kind == .offline || trouble.problem.kind == .unreachable {
        return .offline(lastSeen: trouble.heard)
      }

      return .error(trouble.problem.message)
    }
  }

  static func isOfflineError(_ message: String) -> Bool {
    let lower = message.lowercased()

    return lower.contains("isn't answering")
      || lower.contains("didn't answer")
      || lower.contains("not reachable")
      || lower.contains("can't reach")
      || lower.contains("offline")
      || lower.contains("timed out")
  }
}

private struct InstanceRowModel: Identifiable {
  let member: LinkMember
  let isCurrent: Bool
  let subtitle: String
  let status: InstanceStatus

  var id: String { member.url }
  var rowID: InstanceRowID { .instance(member.url) }
  var isDisabled: Bool { !isCurrent && status.isOffline }

  var helpText: String? {
    if let message = status.errorMessage { return message }

    if let lastSeen = status.lastSeenText { return "\(member.name) is offline · \(lastSeen)" }

    return status.isOffline ? "\(member.name) is offline" : nil
  }

  var accessibilityLabel: String {
    let base = "\(member.name), \(subtitle), \(status.spoken)"

    return isDisabled ? "\(base), unavailable" : base
  }

  @MainActor
  static func all(members: [LinkMember], shown: LinkMember, app: AppModel) -> [InstanceRowModel] {
    let current = members.first { $0.url == shown.url } ?? shown
    let ordered = [current] + members.filter { $0.url != current.url }
    let homeURL = app.ownURL ?? app.group.link?.selfURL
    let homeIsLocal = app.homeClient?.server.isLoopback == true

    return ordered.map { member in
      let isCurrent = member.url == current.url
      let isLocal = isLocalMember(member, homeURL: homeURL, homeIsLocal: homeIsLocal)
      let status = resolveStatus(for: member, isCurrent: isCurrent, app: app)
      let subtitle = resolveSubtitle(for: member, isLocal: isLocal, isCurrent: isCurrent, status: status, app: app)

      return InstanceRowModel(member: member, isCurrent: isCurrent, subtitle: subtitle, status: status)
    }
  }

  private static func isLocalMember(_ member: LinkMember, homeURL: String?, homeIsLocal: Bool) -> Bool {
    if homeIsLocal, member.url == homeURL { return true }

    if let url = URL(string: member.url), Server(origin: url).isLoopback { return true }

    return false
  }

  @MainActor
  private static func resolveSubtitle(
    for member: LinkMember, isLocal: Bool, isCurrent: Bool, status: InstanceStatus, app: AppModel
  ) -> String {
    let base = isLocal ? "This Mac" : (URL(string: member.url)?.host() ?? member.url)

    guard !isCurrent, status == .online, let now = app.group.now(on: member), now.error == nil else { return base }

    let summary = activitySummary(now.items)

    return summary.map { "\(base) · \($0)" } ?? base
  }

  private static func activitySummary(_ items: [LinkedItem]) -> String? {
    var working = 0
    var waiting = 0

    for item in items where item.snoozedUntil == nil {
      if item.status == .running {
        working += 1
      } else if ActivityStatus(item).needsOwner {
        waiting += 1
      }
    }

    var parts: [String] = []

    if waiting > 0 { parts.append("\(waiting) \(waiting == 1 ? "needs" : "need") you") }

    if working > 0 { parts.append("\(working) working") }

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }

  @MainActor
  private static func resolveStatus(for member: LinkMember, isCurrent: Bool, app: AppModel) -> InstanceStatus {
    if app.switchingTo?.url == member.url { return .connecting("Connecting") }

    if isCurrent { return .current(app) }

    return peerStatus(for: member, app: app)
  }

  @MainActor
  private static func peerStatus(for member: LinkMember, app: AppModel) -> InstanceStatus {
    let backend = app.group.backends.backend(member.url)

    if backend?.restarting == true { return .connecting(BackendRestart.words.restarting) }

    if let now = app.group.now(on: member) {
      if let error = now.error {
        return InstanceStatus.isOfflineError(error)
          ? .offline(lastSeen: app.group.lastSeen(on: member))
          : .error(error)
      }

      if let backendError = backend?.error, !backendError.isEmpty { return .error(backendError) }

      return .online
    }

    if member.url == app.ownURL, app.ownVisor != nil { return .online }

    if let problem = app.group.nowRead.problem {
      return InstanceStatus.isOfflineError(problem)
        ? .offline(lastSeen: app.group.lastSeen(on: member))
        : .error(problem)
    }

    if app.group.nowRead.value != nil {
      if let backend {
        if let backendError = backend.error, !backendError.isEmpty { return .error(backendError) }

        return .online
      }

      return .offline(lastSeen: app.group.lastSeen(on: member))
    }

    return .connecting("Connecting")
  }
}

private struct InstanceSwitcherRow: View {
  let row: InstanceRowModel
  let highlighted: Bool
  let action: () -> Void
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    if row.isDisabled {
      content
        .contentShape(.rect)
        .optionalHelp(row.helpText)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(row.accessibilityLabel)
    } else {
      Button(action: action) {
        content
          .rowHighlight(chosen: highlighted, focused: highlighted && vimFocus.showsRing)
      }
      .buttonStyle(.plain)
      .optionalHelp(row.helpText)
      .accessibilityElement(children: .combine)
      .accessibilityLabel(row.accessibilityLabel)
      .accessibilityAddTraits(row.isCurrent ? .isSelected : [])
      .accessibilityIdentifier(row.isCurrent ? "current-instance" : "linked-instance")
    }
  }

  private var content: some View {
    HStack(spacing: Space.sm) {
      InstanceBadge(instance: row.member, size: 28)
        .opacity(row.isDisabled ? 0.55 : 1)

      VStack(alignment: .leading, spacing: 2) {
        Text(row.member.name)
          .font(.system(size: 14, weight: row.isCurrent ? .medium : .regular))
          .foregroundStyle(row.isDisabled ? Palette.muted : Palette.text)
        Text(row.subtitle)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      statusBadge

      Group {
        if row.isCurrent {
          Image(systemName: "checkmark")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.accent)
        }
      }
      .frame(width: 14, alignment: .trailing)
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, 7)
    .frame(minHeight: 50)
  }

  private var statusBadge: some View {
    VStack(alignment: .trailing, spacing: 1) {
      HStack(spacing: 6) {
        Circle()
          .fill(row.status.dotColor)
          .frame(width: 8, height: 8)
        Text(row.status.label)
          .font(.system(size: 12.5))
          .foregroundStyle(row.status.dotColor)
      }

      if let lastSeen = row.status.lastSeenText {
        Text(lastSeen)
          .font(.system(size: 11))
          .foregroundStyle(Palette.dim)
      }
    }
    .lineLimit(1)
    .fixedSize()
  }
}

extension View {
  @ViewBuilder
  fileprivate func optionalHelp(_ text: String?) -> some View {
    if let text { help(text) } else { self }
  }
}
