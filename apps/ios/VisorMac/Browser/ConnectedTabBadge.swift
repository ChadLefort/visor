import SwiftUI
import VisorKit

struct ConnectedTabBadge: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let conversation: String
  let revision: Int
  @State private var tabs: [ControlledTab] = []

  var body: some View {
    ZStack {
      if let first = tabs.first { badge(first) }
    }
    .task(id: "\(conversation) \(revision)") {
      guard let client = app.client else { return }

      await window.seen()

      guard !Task.isCancelled else { return }

      tabs = (try? await client.controlledTabs(conversation)) ?? []
    }
  }

  @ViewBuilder
  private func badge(_ first: ControlledTab) -> some View {
    let place = tabs.count > 1 ? "\(tabs.count) tabs" : first.host
    let label = "An agent can control Chrome" + (place.map { " on \($0)" } ?? "")

    HStack(spacing: Space.xxs + 2) {
      Image(systemName: "globe").font(.system(size: 11, weight: .semibold))
      if let place { Text(place).lineLimit(1) }
    }
    .font(.system(size: 12, weight: .medium))
    .foregroundStyle(Palette.yellow)
    .padding(.horizontal, Space.xs)
    .frame(height: 24)
    .background(Palette.yellow.opacity(0.14), in: .capsule)
    .help(label)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
  }
}
