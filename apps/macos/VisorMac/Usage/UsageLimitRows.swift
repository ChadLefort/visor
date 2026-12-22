import SwiftUI
import VisorKit

struct UsageLimitRows: View {
  let usage: ProviderUsage
  var large = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      UsageNotices(usage: usage)

      if let account = usage.account {
        VStack(alignment: .leading, spacing: 14) {
          ForEach(Array((account.limits ?? []).enumerated()), id: \.offset) { _, limit in
            UsageLimitRow(limit: limit, large: large)
          }
        }

        ForEach(Array((account.readings ?? []).enumerated()), id: \.offset) { _, reading in
          HStack(alignment: .firstTextBaseline) {
            Text(reading.label).font(.system(size: 14)).foregroundStyle(Palette.text)
            Spacer(minLength: Space.md)
            Text(reading.valueLabel).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text)
          }
        }

        if let banked = account.banked {
          Text(banked.label).font(.mono(13)).foregroundStyle(Palette.muted)
        }
      }
    }
  }
}

private struct UsageNotices: View {
  let usage: ProviderUsage

  var body: some View {
    if usage.isStale {
      TimelineView(.periodic(from: .now, by: 30)) { context in
        if let stale = usage.staleNotice(now: context.date) {
          Text(stale).font(.system(size: 13)).foregroundStyle(Palette.yellow)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }

    if usage.isFirstRead {
      Text(UsageReadingWords.shared.loading).font(.system(size: 13)).foregroundStyle(Palette.muted)
    }

    if let notice = usage.notice {
      Text(notice.text).font(.system(size: 13)).foregroundStyle(notice.problem ? Palette.red : Palette.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

struct UsageLimitRow: View {
  let limit: ProviderUsage.Limit
  var large = false

  var body: some View {
    let tint = RingChip.usage(limit.percentage)

    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 10) {
        Label(limit.windowName, systemImage: limit.window.symbol)
          .labelStyle(UsageWindowLabel())
          .font(.system(size: large ? 16 : 14))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .frame(width: large ? 176 : 144, alignment: .leading)

        if let percent = limit.percentage {
          SegmentedBar(fraction: percent / 100, tint: tint, size: large ? .large : .regular)
            .accessibilityHidden(true)

          Text(UsagePercent.text(percent))
            .font(.mono(14, weight: .medium))
            .foregroundStyle(tint)
            .frame(width: large ? 64 : 56, alignment: .trailing)
        } else {
          Spacer(minLength: 0)
          Text("Not reported").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }
      .frame(minHeight: 21)

      Text(limit.resets).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1).frame(minHeight: 20)

      if let amount = limit.amountLabel {
        Text(amount).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

private struct UsageWindowLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.icon.font(.system(size: 12)).foregroundStyle(Palette.muted).frame(width: 14)
      configuration.title
    }
  }
}

extension ProviderUsage.Limit {
  var resets: String {
    guard let reset = resetAt.flatMap(ISO8601.date) else {
      return resetText?.replacing("↻ ", with: "Resets ") ?? "Reset time unavailable"
    }

    let calendar = Calendar.current
    let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: .now), to: reset).day ?? 0
    let when: Date.FormatStyle =
      switch days {
      case ..<1: .dateTime.hour().minute()
      case ..<7: .dateTime.weekday(.abbreviated).hour().minute()
      default: .dateTime.month(.abbreviated).day()
      }

    return "Resets \(reset.formatted(when))"
  }
}
