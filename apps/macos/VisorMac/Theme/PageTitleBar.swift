import SwiftUI

// oxlint-disable-next-line visor/comments -- the Window menu and Mission Control read the window's title
struct PageTitleBar<TitleMenu: View>: ViewModifier {
  let title: String
  let more: String?
  let subtitle: String?
  let menu: TitleMenu?
  var place: Place?
  @Environment(\.pageTitled) private var titled
  @Environment(\.paneModel) private var pane
  @Environment(\.placeBehind) private var behind
  @Environment(\.launchFrames) private var frames

  @ViewBuilder
  func body(content: Content) -> some View {
    let shown = [title, more].compactMap { $0?.isEmpty == false ? $0 : nil }.joined(separator: " ")

    if titled {
      content
    } else if pane != nil {
      content.environment(\.pageTitled, true).paneTitle(PaneTitle(title: shown, subtitle: subtitle))
    } else {
      content
        .environment(\.pageTitled, true)
        .environment(\.topRowRoom, place?.topRowRoom)
        .navigationTitle(behind ? "" : shown)
        .navigationSubtitle(behind ? "" : subtitle ?? "")
        .toolbar(removing: .title)
        .toolbar {
          if !behind, place == nil, frames.opened(.toolbar) {
            ToolbarItem(placement: .navigation) { label(shown).windowTitle() }
              .sharedBackgroundVisibility(.hidden)
          }
        }
    }
  }

  @ViewBuilder
  private func label(_ shown: String) -> some View {
    if let menu {
      Menu {
        menu
      } label: {
        PageTitleLabel(title: shown, subtitle: subtitle)
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.visible)
      .fixedSize()
    } else {
      PageTitleLabel(title: shown, subtitle: subtitle)
    }
  }
}

extension Place {
  fileprivate var topRowRoom: CGFloat { self == .github ? 1100 : 1000 }
}

extension View {
  func placeTitle(_ place: Place, _ title: String? = nil, subtitle: String? = nil, heads: Bool = false) -> some View {
    modifier(
      PageTitleBar(
        title: title ?? place.title, more: nil, subtitle: subtitle, menu: Optional<EmptyView>.none,
        place: heads ? nil : place))
  }

  func windowTitle() -> some View { padding(.leading, Space.md).windowLightsClearance() }
}

struct PageTitleLabel: View {
  let title: String
  var subtitle: String?
  @Environment(\.toolbarNarrow) private var narrow

  var body: some View {
    // oxlint-disable-next-line visor/comments -- NSToolbar gives an item its ideal width, so a long title would push the window's own buttons into the overflow menu
    WrappingRow(spacing: 0, widest: narrow ? 380 : 760) {
      HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
        Text(title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text).layoutPriority(1)

        if let subtitle, !subtitle.isEmpty {
          Text(subtitle).font(.desk(.note)).foregroundStyle(Palette.dim)
        }
      }
    }
    .lineLimit(1)
    .help(title)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

extension EnvironmentValues {
  @Entry var pageTitled = false
  @Entry var topRowRoom: CGFloat?
}
