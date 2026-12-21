import SwiftUI
import VisorKit

struct SidebarFooter: View {
  @Environment(AppModel.self) private var app
  @State private var switcherOpen = false

  var body: some View {
    let switchable = app.group.members.count > 1 && (app.viewing ?? app.shownInstance) != nil

    HStack(spacing: Space.sm) {
      switcher

      Spacer(minLength: 0)

      NotificationsBell()
        .buttonStyle(.plain)
        .font(.system(size: 15, weight: .light))
        .foregroundStyle(Palette.muted)
        .contentShape(.rect)
    }
    .padding(.leading, switchable ? Space.xs : Space.md)
    .padding(.trailing, Space.sm)
    .frame(height: 60)
  }

  @ViewBuilder
  private var switcher: some View {
    let members = app.group.members

    if members.count > 1, let shown = app.viewing ?? app.shownInstance {
      Button {
        switcherOpen.toggle()
      } label: {
        identity(switchable: true)
          .padding(.horizontal, Space.xs)
          .padding(.vertical, 6)
          .rowHighlight(chosen: switcherOpen, focused: false, radius: Space.rowRadius)
      }
      .buttonStyle(.plain)
      .vimKeyboardRing(radius: Space.rowRadius)
      .help("Switch instance")
      .accessibilityLabel("\(name), \(words)")
      .accessibilityHint("Switch instance")
      .accessibilityIdentifier("instance-switcher")
      .anchoredPopover(isPresented: $switcherOpen, attachmentAnchor: .point(.topTrailing), arrowEdge: .top) {
        InstanceSwitcherPopover(members: members, shown: shown) { switcherOpen = false }
      }
      #if DEBUG
        .showsForCapture("instance-switcher", ready: members.count > 1) { switcherOpen = true }
      #endif
    } else {
      identity(switchable: false)
    }
  }

  private static let badge: CGFloat = 26

  private func identity(switchable: Bool) -> some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 11) {
        badge

        VStack(alignment: .leading, spacing: 1) {
          Text(name).font(.system(size: 13)).foregroundStyle(Palette.text)
          Text(words).font(.system(size: 11.5)).foregroundStyle(color)
        }
        .lineLimit(1)
        .fixedSize()

        if switchable {
          Image(systemName: "chevron.up.chevron.down")
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(Palette.dim)
            .padding(.leading, 2)
        }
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

  private var status: InstanceStatus { app.switchingTo != nil ? .connecting("Switching…") : .current(app) }

  private var words: String { status.summary }

  private var color: Color { status.dotColor }
}
