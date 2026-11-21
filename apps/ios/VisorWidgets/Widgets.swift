import SwiftUI
import WidgetKit

struct SnapshotEntry: TimelineEntry {
  let date: Date
  let snapshot: WidgetSnapshot
}

/// Reads what the app last saved; the app reloads the widgets whenever it changes.
struct SnapshotProvider: TimelineProvider {
  func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: .now, snapshot: .preview) }

  func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
    completion(SnapshotEntry(date: .now, snapshot: context.isPreview ? .preview : WidgetStore.read()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
    completion(
      Timeline(
        entries: [SnapshotEntry(date: .now, snapshot: WidgetStore.read())],
        policy: .after(.now.addingTimeInterval(15 * 60))))
  }
}

/// How many things need the owner, and the first of them.
struct NeedsYouWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "visor.needs-you", provider: SnapshotProvider()) { entry in
      NeedsYouWidgetView(snapshot: entry.snapshot)
        .containerBackground(Palette.bg, for: .widget)
    }
    .configurationDisplayName("Needs you")
    .description("Approvals, blockers and questions waiting on you.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline,
    ])
  }
}

struct NeedsYouWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let snapshot: WidgetSnapshot

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 0) {
          Text("\(snapshot.needCount)").font(.title2.weight(.semibold))
          Image(systemName: "checkmark.shield").font(.caption2)
        }
      }
      .widgetURL(URL(string: "visor://needs"))
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        Label("\(snapshot.needCount) need you", systemImage: "checkmark.shield").font(.headline)
        if let first = snapshot.needs.first { Text(first.title).font(.caption).lineLimit(2) }
      }
      .widgetURL(URL(string: "visor://needs"))
    case .accessoryInline:
      Label("\(snapshot.needCount) need you", systemImage: "checkmark.shield")
    case .systemSmall:
      small
    default:
      list(limit: family == .systemLarge ? 6 : 3)
    }
  }

  private var small: some View {
    VStack(alignment: .leading, spacing: 6) {
      SentinelMark().frame(width: 34)
      Spacer(minLength: 0)
      Text("\(snapshot.needCount)").font(.system(size: 40, weight: .semibold, design: .monospaced)).foregroundStyle(
        Palette.text)
      Text(snapshot.needCount == 1 ? "thing needs you" : "things need you").font(.caption).foregroundStyle(
        Palette.muted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .widgetURL(URL(string: "visor://needs"))
  }

  private func list(limit: Int) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        Text("Needs you").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
        Spacer()
        Text("\(snapshot.needCount)").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.accent)
      }

      if snapshot.needs.isEmpty {
        Spacer()
        Text("Nothing needs you.").font(.subheadline).foregroundStyle(Palette.dim)
        Spacer()
      }

      ForEach(snapshot.needs.prefix(limit)) { item in
        Link(destination: URL(string: item.key.isEmpty ? "visor://needs" : "visor://chat/\(item.key)")!) {
          WidgetRow(item: item)
        }
      }

      if limit > 3, let running = snapshot.running.first {
        Divider().overlay(Palette.borderSubtle)
        Link(destination: URL(string: "visor://chat/\(running.key)")!) { WidgetRow(item: running) }
      }

      Spacer(minLength: 0)
    }
  }
}

struct WidgetRow: View {
  let item: WidgetSnapshot.Item

  var body: some View {
    HStack(spacing: 10) {
      Image(systemName: symbol).font(.footnote.weight(.semibold)).foregroundStyle(color).frame(width: 16)

      VStack(alignment: .leading, spacing: 1) {
        Text(item.title).font(.subheadline).foregroundStyle(Palette.text).lineLimit(1)
        Text(item.detail).font(.caption2).foregroundStyle(Palette.dim).lineLimit(1)
      }
    }
  }

  private var symbol: String {
    switch item.kind {
    case "approval": "checkmark.shield"
    case "blocked": "exclamationmark.circle"
    case "question": "questionmark.bubble"
    case "running": "circle.dotted"
    default: "checkmark"
    }
  }

  private var color: Color {
    switch item.kind {
    case "approval", "question": Palette.yellow
    case "blocked": Palette.red
    case "running": Palette.accent
    default: Palette.green
    }
  }
}

/// What's working now.
struct WorkingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "visor.working", provider: SnapshotProvider()) { entry in
      WorkingWidgetView(snapshot: entry.snapshot)
        .containerBackground(Palette.bg, for: .widget)
    }
    .configurationDisplayName("Working")
    .description("What Visor is working on right now.")
    .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct WorkingWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let snapshot: WidgetSnapshot

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        SentinelMark().frame(width: 26)
        Text("Working").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
      }

      if snapshot.running.isEmpty {
        Spacer()
        Text("Nothing running.").font(.subheadline).foregroundStyle(Palette.dim)
      }

      ForEach(snapshot.running.prefix(family == .systemSmall ? 1 : 3)) { item in
        Link(destination: URL(string: item.key.isEmpty ? "visor://needs" : "visor://chat/\(item.key)")!) {
          WidgetRow(item: item)
        }
      }

      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
