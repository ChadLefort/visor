import SwiftUI
import VisorKit

struct ConnectedTabBadge: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @Environment(\.windowVisibility) private var window
  @Environment(\.paneModel) private var paneModel
  let conversation: String
  let compact: Bool

  private var read: Cached<[ControlledTab]> {
    app.queries[BrowserExtensionService.tabs(of: conversation)]
  }

  private var tabs: [ControlledTab] { read.value ?? [] }

  var body: some View {
    let linked = store.linkedPane(for: conversation, kind: .browser)

    ZStack {
      if let first = tabs.first {
        extensionBadge(first, linked: linked)
      } else if let linked, let browser = store.models[linked]?.browserPane {
        paneBadge(linked, browser: browser)
      }
    }
    .task(id: conversation) {
      await window.seen()

      guard !Task.isCancelled else { return }

      await read.watch()
    }
  }

  private func extensionBadge(_ first: ControlledTab, linked: PaneID?) -> some View {
    let place = tabs.count > 1 ? "\(tabs.count) tabs" : first.host
    let label = "An agent can control Chrome" + (place.map { " on \($0)" } ?? "")

    return badge(tint: Palette.yellow, warns: true, arrow: linked != nil, help: label, label: label) {
      if let place { Text(place).lineLimit(1) }
    } action: {
      _ = store.openLinkedPane(for: conversation, kind: .browser, from: paneModel?.id, focusing: true)
    }
  }

  private func paneBadge(_ pane: PaneID, browser: BrowserPaneModel) -> some View {
    let place = browser.subtitle ?? browser.title

    return badge(
      tint: Palette.accent, warns: false, arrow: !compact, help: "Focus linked browser pane",
      label: "Browser pane: \(place)"
    ) {
      if !compact { Text(place).lineLimit(1).truncationMode(.tail).frame(maxWidth: 160) }
    } action: {
      store.focusPane(pane)
    }
  }

  private func badge<Place: View>(
    tint: Color, warns: Bool, arrow: Bool, help: String, label: String, @ViewBuilder place: () -> Place,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: Space.xxs + 2) {
        Image(systemName: "globe").font(.system(size: 11, weight: .semibold))
        place()
        if arrow { Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .bold)) }
      }
      .font(.desk(.caption, weight: .medium))
      .foregroundStyle(tint)
      .padding(.horizontal, Space.xs)
      .frame(height: HeaderLinks.height)
      .background(tint.opacity(warns ? 0.14 : 0), in: .capsule)
      .headerChip()
    }
    .buttonStyle(.plain)
    .help(help)
    .accessibilityLabel(label)
  }
}
