import SwiftUI
import VisorKit

struct SidebarFooter: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    HStack(spacing: Space.sm) {
      switcher

      Spacer(minLength: 0)

      NotificationsBell()
        .buttonStyle(.plain)
        .font(.system(size: 15, weight: .light))
        .foregroundStyle(Palette.muted)
        .frame(minWidth: 30, minHeight: 30)
        .contentShape(.rect)
    }
    .padding(.leading, Space.md)
    .padding(.trailing, Space.xs)
    .frame(height: 60)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.06)).frame(height: 1) }
  }

  @ViewBuilder
  private var switcher: some View {
    let members = app.group.members

    if members.count > 1, let shown = app.viewing ?? app.shownInstance {
      Menu {
        VisorSwitchMenuItems(members: members, shown: shown)
      } label: {
        identity
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
    } else {
      identity
    }
  }

  private static let badge: CGFloat = 26

  private var identity: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 11) {
        badge

        VStack(alignment: .leading, spacing: 1) {
          Text(name).font(.system(size: 13)).foregroundStyle(Palette.text)
          Text(words).font(.system(size: 11.5)).foregroundStyle(color)
        }
        .lineLimit(1)
        .fixedSize()
      }

      badge.help("\(name), \(words)")
    }
  }

  @ViewBuilder
  private var badge: some View {
    if let shown = app.switchingTo ?? app.viewing ?? app.shownInstance {
      InstanceBadge(instance: shown, size: Self.badge)
    } else {
      TalkRowMark(glows: false).frame(width: Self.badge, height: Self.badge)
    }
  }

  private var name: String {
    (app.switchingTo ?? app.viewing ?? app.shownInstance)?.name ?? app.server?.origin.host() ?? "Visor"
  }

  private var words: String {
    if app.switchingTo != nil { return "Switching…" }

    if let problem = app.live.problem { return problem }

    return switch app.live.status {
    case .connected: "Connected"
    case .connecting: "Connecting"
    case .failing(let trouble): trouble.problem.message
    }
  }

  private var color: Color {
    if app.live.problem != nil || app.live.status.trouble != nil { return Palette.red }

    return app.live.status == .connected ? Palette.green : Palette.muted
  }
}
