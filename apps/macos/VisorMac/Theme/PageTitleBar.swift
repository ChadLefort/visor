import SwiftUI

// oxlint-disable-next-line visor/comments -- macOS Window menu and Mission Control read the window title
/// The window keeps the title for its Window menu and Mission Control.
struct PageTitleBar<TitleMenu: View>: ViewModifier {
  let title: String
  let more: String?
  let subtitle: String?
  let menu: TitleMenu?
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
        .navigationTitle(behind ? "" : shown)
        .navigationSubtitle(behind ? "" : subtitle ?? "")
        .toolbar(removing: .title)
        .toolbar {
          if !behind, frames.opened(.toolbar) {
            ToolbarItem(placement: .navigation) { label(shown).windowLightsClearance() }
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

struct PageTitleLabel: View {
  let title: String
  var subtitle: String?
  @Environment(\.toolbarNarrow) private var narrow

  var body: some View {
    // oxlint-disable-next-line visor/comments -- NSToolbar gives an item its ideal width and folds the ones after it away
    // A long title is cut short here, or it would push the window's own buttons into the overflow menu.
    WrappingRow(spacing: 0, widest: narrow ? 240 : 480) {
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)

        if let subtitle, !subtitle.isEmpty {
          Text(subtitle).font(.system(size: 12)).foregroundStyle(Palette.dim)
        }
      }
    }
    .lineLimit(1)
    .padding(.leading, Space.xs)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

extension EnvironmentValues {
  @Entry var pageTitled = false
}
