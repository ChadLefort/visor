import Foundation
import SwiftUI
import VisorKit
import WidgetKit

struct SnapshotEntry: TimelineEntry {
  let date: Date
  let snapshot: WidgetSnapshot
}

/// Serves the app group's latest snapshot immediately for previews and snapshots, and refreshes
/// directly from Visor over `SharedSession` on timeline reloads with clean fallback to cached data.
struct SnapshotProvider: TimelineProvider {
  func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: .now, snapshot: .preview) }

  func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
    completion(SnapshotEntry(date: .now, snapshot: context.isPreview ? .preview : AppGroup.snapshot))
  }

  func getTimeline(in context: Context, completion: @escaping (WidgetKit.Timeline<SnapshotEntry>) -> Void) {
    Task {
      let snapshot = await Self.freshSnapshot()

      completion(
        WidgetKit.Timeline(
          entries: [SnapshotEntry(date: .now, snapshot: snapshot)],
          policy: .after(.now.addingTimeInterval(15 * 60))))
    }
  }

  private nonisolated static func freshSnapshot() async -> WidgetSnapshot {
    let current = AppGroup.snapshot

    guard let saved = AppGroup.session?.load() else { return current }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.timeoutIntervalForRequest = 4
    configuration.timeoutIntervalForResource = 5

    let client = VisorClient(server: saved.server, cookie: saved.cookie, configuration: configuration)

    async let needs = try? client.needs()
    async let dashboard = try? client.dashboard()
    let (latestNeeds, latestDashboard) = await (needs, dashboard)

    guard latestNeeds != nil || latestDashboard != nil else { return current }

    let updated = WidgetSnapshot.from(needs: latestNeeds, dashboard: latestDashboard, previous: current)

    AppGroup.cacheFromWidget(updated)

    return updated
  }
}

/// Reloads the shared theme before reading `Palette.bg` for the widget container and drawing the
/// content, because the widget extension can outlive theme changes made in the app.
private struct WidgetHost<Content: View>: View {
  @Environment(\.widgetFamily) private var family
  let content: (WidgetFamily) -> Content

  var body: some View {
    let _ = ThemeStore.shared.reload()

    content(family)
      .containerBackground(Palette.bg, for: .widget)
  }
}

struct NeedsYouWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "visor.needs-you", provider: SnapshotProvider()) { entry in
      WidgetHost { family in
        NeedsYouWidgetView(snapshot: entry.snapshot, family: family)
      }
    }
    .configurationDisplayName("Needs you")
    .description("Approvals, blockers and questions waiting on you.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline,
    ])
  }
}

struct WorkingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "visor.working", provider: SnapshotProvider()) { entry in
      WidgetHost { family in
        WorkingWidgetView(snapshot: entry.snapshot, family: family)
      }
    }
    .configurationDisplayName("Working")
    .description("What Visor is working on right now.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct AskVisorWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "visor.ask-visor", provider: SnapshotProvider()) { entry in
      WidgetHost { family in
        AskVisorWidgetView(snapshot: entry.snapshot, family: family)
      }
    }
    .configurationDisplayName("Ask Visor")
    .description("Ask by voice, open Sentinel, or start a new chat.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}
