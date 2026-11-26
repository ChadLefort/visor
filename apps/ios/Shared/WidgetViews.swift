import AppIntents
import SwiftUI
import VisorKit
import WidgetKit

// Home and Lock Screen widget views live here so VisorWidgets and VisorSnapshotTests render the
// exact same views. VisorWidgets reloads ThemeStore before drawing so VisorSnapshotTests can hold
// the theme it applies.

struct NeedsYouWidgetView: View {
  let snapshot: WidgetSnapshot
  let family: WidgetFamily

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 0) {
          Text("\(snapshot.needCount)").font(.title2.weight(.semibold)).monospacedDigit()
          Image(systemName: "checkmark.shield").font(.caption2)
        }
      }
      .widgetURL(DeepLink.needs.url)
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        Label("\(snapshot.needCount) need you", systemImage: "checkmark.shield").font(.headline)
        if let first = snapshot.needs.first { Text(first.title).font(.caption).lineLimit(2) }
      }
      .widgetURL(DeepLink.needs.url)
    case .accessoryInline:
      Label("\(snapshot.needCount) need you", systemImage: "checkmark.shield")
    case .systemSmall:
      small
    default:
      list(limit: family == .systemLarge ? WidgetSnapshot.maxNeeds : 3)
    }
  }

  private var small: some View {
    let colors = SurfaceColors.theme

    return VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .center, spacing: 6) {
        SentinelMark().frame(width: 24, height: 24)
        Spacer(minLength: 0)
        Text("\(snapshot.needCount)")
          .font(.system(size: 16, weight: .semibold, design: .monospaced))
          .foregroundStyle(snapshot.needCount > 0 ? colors.accent : colors.muted)
      }

      if let first = snapshot.needs.first {
        HStack(alignment: .top, spacing: 6) {
          Image(systemName: first.kind.symbol)
            .font(.caption.weight(.semibold))
            .foregroundStyle(colors(first.kind.role))
            .padding(.top, 2)
          VStack(alignment: .leading, spacing: 2) {
            Text(first.title).font(.footnote.weight(.semibold)).foregroundStyle(colors.text).lineLimit(2)
            Text(first.detail).font(.caption2).foregroundStyle(Palette.dim).lineLimit(1)
          }
        }

        Spacer(minLength: 0)

        if let key = first.conversation, first.approvalLabel != nil {
          Button(intent: ApproveFromWidgetIntent(key: key)) {
            WidgetControlPill(title: "Approve", systemImage: "faceid", prominent: true, expand: true)
          }
          .buttonStyle(.plain)
        } else if let key = first.conversation, first.canAnswer {
          Link(destination: DeepLink.reply(key).url) {
            WidgetControlPill(title: "Answer", systemImage: "arrowshape.turn.up.left", expand: true)
          }
        }
      } else {
        Spacer(minLength: 0)
        Text("All clear").font(.headline).foregroundStyle(colors.text)
        Text("Nothing needs you.").font(.caption).foregroundStyle(Palette.dim)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL((snapshot.needs.first?.destination ?? .needs).url)
  }

  private func list(limit: Int) -> some View {
    let hasQuickReplies = snapshot.needs.prefix(2).contains { $0.canAnswer && !$0.replies.isEmpty }
    let shown = family == .systemMedium && hasQuickReplies ? 2 : limit

    return VStack(alignment: .leading, spacing: 8) {
      HStack {
        Text("Needs you").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
        Spacer()
        Text("\(snapshot.needCount)").font(.subheadline.weight(.semibold)).monospacedDigit()
          .foregroundStyle(snapshot.needCount > 0 ? Palette.accent : Palette.dim)
      }

      if snapshot.needs.isEmpty {
        Spacer(minLength: 0)
        Text("Nothing needs you.").font(.subheadline).foregroundStyle(Palette.dim)
        Spacer(minLength: 0)
      }

      ForEach(snapshot.needs.prefix(shown)) { need in
        NeedWidgetRow(need: need)
      }

      if limit > 3, let running = snapshot.running.first {
        Divider().overlay(Palette.borderSubtle)
        Link(destination: DeepLink.chat(running.key).url) {
          WorkingWidgetRow(item: running)
        }
      }

      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL(DeepLink.needs.url)
  }
}

private struct NeedWidgetRow: View {
  let need: WidgetSnapshot.Need

  var body: some View {
    let colors = SurfaceColors.theme

    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 8) {
        Link(destination: need.destination.url) {
          HStack(spacing: 8) {
            Image(systemName: need.kind.symbol)
              .font(.footnote.weight(.semibold))
              .foregroundStyle(colors(need.kind.role))
              .frame(width: 16)

            VStack(alignment: .leading, spacing: 1) {
              Text(need.title).font(.footnote.weight(.medium)).foregroundStyle(colors.text).lineLimit(1)
              Text(need.detail).font(.caption2).foregroundStyle(Palette.dim).lineLimit(1)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }

        if let key = need.conversation, need.approvalLabel != nil {
          Button(intent: ApproveFromWidgetIntent(key: key)) {
            WidgetControlPill(title: "Approve", systemImage: "faceid", prominent: true)
          }
          .buttonStyle(.plain)
        } else if let key = need.conversation, need.canAnswer, need.replies.isEmpty {
          Link(destination: DeepLink.reply(key).url) {
            WidgetControlPill(title: "Answer")
          }
        }
      }

      if let key = need.conversation, need.canAnswer, !need.replies.isEmpty {
        HStack(spacing: 6) {
          ForEach(need.replies.prefix(2)) { reply in
            Button(intent: ReplyFromWidgetIntent(key: key, answer: reply.answer)) {
              WidgetControlPill(title: reply.label)
            }
            .buttonStyle(.plain)
          }

          Link(destination: DeepLink.reply(key).url) {
            WidgetControlPill(title: "Answer")
          }
        }
        .padding(.leading, 24)
      }
    }
  }
}

struct WorkingWidgetView: View {
  let snapshot: WidgetSnapshot
  let family: WidgetFamily

  var body: some View {
    if snapshot.running.isEmpty {
      empty
    } else if family == .systemSmall, let lead = snapshot.running.first {
      small(lead)
    } else if snapshot.running.count == 1, let lead = snapshot.running.first {
      mediumSingle(lead)
    } else {
      mediumList
    }
  }

  private var empty: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        SentinelMark().frame(width: 24, height: 24)
        Text("Working").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
      }
      Spacer(minLength: 0)
      Text("Nothing running.").font(.subheadline).foregroundStyle(Palette.dim)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL(DeepLink.home.url)
  }

  private func small(_ item: WidgetSnapshot.Running) -> some View {
    let colors = SurfaceColors.theme
    let tint = colors(item.run.status.role)

    return VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .top) {
        StageRing(
          progress: item.run.progress, color: tint, track: colors.track, number: item.run.ringNumber,
          symbol: item.run.ringSymbol, textColor: colors.text, lineWidth: 3.5
        )
        .frame(width: 34, height: 34)
        Spacer(minLength: 4)
        WidgetRunTime(run: item.run)
      }

      Spacer(minLength: 0)

      VStack(alignment: .leading, spacing: 3) {
        Text(item.run.title).font(.subheadline.weight(.semibold)).foregroundStyle(colors.text).lineLimit(2)
        Text(item.run.line).font(.caption2.monospaced()).foregroundStyle(colors.muted).lineLimit(1)

        if snapshot.runningCount > 1 {
          Text("+\(snapshot.runningCount - 1) more").font(.caption2).foregroundStyle(Palette.dim)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL(DeepLink.chat(item.key).url)
  }

  private func mediumSingle(_ item: WidgetSnapshot.Running) -> some View {
    let colors = SurfaceColors.theme
    let tint = colors(item.run.status.role)

    return VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        StageRing(
          progress: item.run.progress, color: tint, track: colors.track, number: item.run.ringNumber,
          symbol: item.run.ringSymbol, textColor: colors.text, lineWidth: 3.5
        )
        .frame(width: 34, height: 34)

        VStack(alignment: .leading, spacing: 2) {
          Text(item.run.title).font(.subheadline.weight(.semibold)).foregroundStyle(colors.text).lineLimit(1)
          Text(item.run.line).font(.caption.monospaced()).foregroundStyle(colors.muted).lineLimit(1)
        }

        Spacer(minLength: 4)
        WidgetRunTime(run: item.run, font: .caption.weight(.semibold).monospaced())
      }

      if !item.run.isChat, item.run.stageCount > 1 {
        StageBar(run: item.run, color: tint, track: colors.track)
      }

      Text(item.detail).font(.caption).foregroundStyle(colors.muted).lineLimit(1)

      Spacer(minLength: 0)

      HStack(spacing: 8) {
        Button(intent: StopRunIntent(key: item.key)) {
          WidgetControlPill(title: "Stop", systemImage: "stop.fill", tint: colors.red, expand: true)
        }
        .buttonStyle(.plain)

        Link(destination: DeepLink.chat(item.key).url) {
          WidgetControlPill(title: "Open", expand: true)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL(DeepLink.chat(item.key).url)
  }

  private var mediumList: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        SentinelMark().frame(width: 22, height: 22)
        Text("\(snapshot.runningCount) running").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
        Spacer()
        if snapshot.runningCount > WidgetSnapshot.maxRunning {
          Text("+\(snapshot.runningCount - WidgetSnapshot.maxRunning) more").font(.caption2)
            .foregroundStyle(Palette.dim)
        }
      }

      ForEach(snapshot.running.prefix(WidgetSnapshot.maxRunning)) { item in
        Link(destination: DeepLink.chat(item.key).url) {
          WorkingWidgetRow(item: item)
        }
      }

      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .widgetURL(DeepLink.home.url)
  }
}

private struct WorkingWidgetRow: View {
  let item: WidgetSnapshot.Running

  var body: some View {
    let colors = SurfaceColors.theme
    let tint = colors(item.run.status.role)

    HStack(spacing: 8) {
      StageRing(
        progress: item.run.progress, color: tint, track: colors.track, number: item.run.ringNumber,
        symbol: item.run.ringSymbol, textColor: colors.text, lineWidth: 2.5
      )
      .frame(width: 22, height: 22)

      VStack(alignment: .leading, spacing: 1) {
        Text(item.run.title).font(.footnote.weight(.medium)).foregroundStyle(colors.text).lineLimit(1)
        Text(item.run.line).font(.caption2.monospaced()).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: 4)
      WidgetRunTime(run: item.run)
    }
  }
}

struct AskVisorWidgetView: View {
  let snapshot: WidgetSnapshot
  let family: WidgetFamily

  var body: some View {
    if family == .systemSmall {
      VStack(alignment: .leading, spacing: 10) {
        SentinelMark(glow: Palette.accent, halo: 1.5).frame(width: 40, height: 40)
        Spacer(minLength: 0)
        Text(summary).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
        Button(intent: AskVisorIntent()) {
          WidgetControlPill(title: "Ask Visor", systemImage: "waveform.badge.mic", prominent: true, expand: true)
        }
        .buttonStyle(.plain)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .widgetURL(DeepLink.sentinel.url)
    } else {
      VStack(alignment: .leading, spacing: 12) {
        HStack(spacing: 12) {
          SentinelMark(glow: Palette.accent, halo: 1.5).frame(width: 38, height: 38)
          VStack(alignment: .leading, spacing: 2) {
            Text("Visor").font(.headline).foregroundStyle(Palette.text)
            Text(summary).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
          }
          Spacer(minLength: 0)
        }

        Spacer(minLength: 0)

        HStack(spacing: 8) {
          Button(intent: AskVisorIntent()) {
            WidgetControlPill(title: "Ask", systemImage: "waveform.badge.mic", prominent: true, expand: true)
          }
          .buttonStyle(.plain)

          Button(intent: TalkToVisorIntent()) {
            WidgetControlPill(title: "Talk", systemImage: "waveform", expand: true)
          }
          .buttonStyle(.plain)

          Button(intent: OpenNewChatIntent()) {
            WidgetControlPill(title: "New chat", systemImage: "plus.bubble", expand: true)
          }
          .buttonStyle(.plain)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .widgetURL(DeepLink.sentinel.url)
    }
  }

  private var summary: String {
    var parts: [String] = []

    if snapshot.needCount > 0 {
      parts.append("\(snapshot.needCount) need\(snapshot.needCount == 1 ? "s" : "") you")
    }

    if snapshot.runningCount > 0 {
      parts.append("\(snapshot.runningCount) running")
    }

    return parts.isEmpty ? "Ready" : parts.joined(separator: " · ")
  }
}

private struct WidgetRunTime: View {
  let run: RunsActivity.Run
  var font: Font = .caption2.monospaced()

  var body: some View {
    Text(timerInterval: run.started...Date.distantFuture, countsDown: false)
      .font(font).monospacedDigit().foregroundStyle(SurfaceColors.theme(run.status.role))
      .lineLimit(1)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: 64, alignment: .trailing)
  }
}

/// Interactive pill control for widgets: solid accent for primary actions, Liquid Glass for
/// secondary controls so content backgrounds stay flat.
private struct WidgetControlPill: View {
  let title: String
  var systemImage: String?
  var tint: Color?
  var prominent = false
  var expand = false

  var body: some View {
    let foreground: Color = prominent ? Palette.onAccent : (tint ?? Palette.text)
    let glass: Glass =
      tint.map { .regular.tint($0.opacity(0.2)) } ?? Palette.glass

    HStack(spacing: 4) {
      if let systemImage {
        Image(systemName: systemImage).font(.caption2.weight(.semibold))
      }

      Text(title).font(.caption.weight(.semibold)).lineLimit(1)
    }
    .foregroundStyle(foreground)
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .frame(maxWidth: expand ? .infinity : nil)
    .background {
      if prominent {
        Capsule().fill(Palette.accent)
      }
    }
    .modifier(PillGlass(enabled: !prominent, glass: glass))
  }
}

private struct PillGlass: ViewModifier {
  let enabled: Bool
  let glass: Glass

  func body(content: Content) -> some View {
    if enabled {
      content.glassEffect(glass, in: .capsule)
    } else {
      content
    }
  }
}
