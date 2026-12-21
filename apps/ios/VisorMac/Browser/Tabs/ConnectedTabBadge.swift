import SwiftUI
import VisorKit

struct ConnectedTabBadge: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @Environment(\.paneModel) private var paneModel
  let conversation: String
  let revision: Int

  private var read: Cached<[ControlledTab]> {
    app.queries[BrowserExtensionService.tabs(of: conversation)]
  }

  private var tabs: [ControlledTab] { read.value ?? [] }

  var body: some View {
    let store = PaneStore.shared
    let linked = store.linkedPane(for: conversation, kind: .browser)

    ZStack {
      if let first = tabs.first {
        extensionBadge(first, linked: linked)
      } else if let linked, let browser = store.models[linked]?.browserPane {
        paneBadge(linked, browser: browser)
      }
    }
    .task(id: "\(conversation) \(revision)") {
      await window.seen()

      guard !Task.isCancelled else { return }

      await read.load()
    }
  }

  @ViewBuilder
  private func extensionBadge(_ first: ControlledTab, linked: PaneID?) -> some View {
    let place = tabs.count > 1 ? "\(tabs.count) tabs" : first.host
    let label = "An agent can control Chrome" + (place.map { " on \($0)" } ?? "")

    Button {
      _ = PaneStore.shared.openLinkedPane(for: conversation, kind: .browser, from: paneModel?.id, focusing: true)
    } label: {
      HStack(spacing: Space.xxs + 2) {
        Image(systemName: "globe").font(.system(size: 11, weight: .semibold))
        if let place { Text(place).lineLimit(1) }
        if linked != nil { Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .bold)) }
      }
      .font(.system(size: 12, weight: .medium))
      .foregroundStyle(Palette.yellow)
      .padding(.horizontal, Space.xs)
      .frame(height: 24)
      .background(Palette.yellow.opacity(0.14), in: .capsule)
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .help(label)
    .accessibilityLabel(label)
  }

  @ViewBuilder
  private func paneBadge(_ pane: PaneID, browser: BrowserPaneModel) -> some View {
    let place = browser.subtitle ?? browser.title
    let label = "Browser pane: \(place)"

    Button {
      PaneStore.shared.focusPane(pane)
    } label: {
      HStack(spacing: Space.xxs + 2) {
        Image(systemName: "globe").font(.system(size: 11, weight: .semibold))
        Text(place).lineLimit(1).truncationMode(.tail).frame(maxWidth: 160)
        Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .bold))
      }
      .font(.system(size: 12, weight: .medium))
      .foregroundStyle(Palette.accent)
      .padding(.horizontal, Space.xs)
      .frame(height: 24)
      .background(Palette.accent.opacity(0.14), in: .capsule)
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .help("Focus linked browser pane")
    .accessibilityLabel(label)
  }
}
