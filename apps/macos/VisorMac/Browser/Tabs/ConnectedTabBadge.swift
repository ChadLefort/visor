import SwiftUI
import VisorKit

struct ConnectedTabBadge: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @Environment(\.windowVisibility) private var window
  @Environment(\.paneModel) private var paneModel
  @Environment(\.barControlHeight) private var height
  let conversation: String

  private var read: Cached<[ControlledTab]> {
    app.queries[BrowserExtensionService.tabs(of: conversation)]
  }

  private var tabs: [ControlledTab] { read.value ?? [] }

  var body: some View {
    let linked = store.linkedPane(for: conversation, kind: .browser)

    ZStack {
      if let first = tabs.first { badge(first, linked: linked) }
    }
    .task(id: conversation) {
      await window.seen()

      guard !Task.isCancelled else { return }

      await read.watch()
    }
  }

  private func badge(_ first: ControlledTab, linked: PaneID?) -> some View {
    let place = tabs.count > 1 ? "\(tabs.count) tabs" : first.host
    let label = "An agent can control Chrome" + (place.map { " on \($0)" } ?? "")

    return Button {
      _ = store.openLinkedPane(for: conversation, kind: .browser, from: paneModel?.id, focusing: true)
    } label: {
      HStack(spacing: Space.xxs + 2) {
        Image(systemName: "globe").font(.system(size: 11, weight: .semibold))
        if let place { Text(place).lineLimit(1) }
        if linked != nil { Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .bold)) }
      }
      .font(.desk(.caption, weight: .medium))
      .foregroundStyle(Palette.yellow)
      .padding(.horizontal, Space.sm)
      .frame(height: height)
      .background(Palette.yellow.opacity(0.14), in: .capsule)
      .controlGlass(in: .capsule)
      .fixedSize()
    }
    .buttonStyle(.plain)
    .help(label)
    .accessibilityLabel(label)
  }
}
