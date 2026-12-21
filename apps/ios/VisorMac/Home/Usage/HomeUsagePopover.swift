import SwiftUI
import VisorKit

struct HomeUsagePopover: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  let open: (String?) -> Void

  var body: some View {
    VStack(spacing: 0) {
      PopoverPanel(width: PopoverWidth.rich, maxHeight: 500) {
        PopoverHeading("Account limits")

        limits
      }

      VStack(spacing: 0) {
        PopoverSeparator()

        Button {
          open(nil)
        } label: {
          HStack {
            Text("Open Usage").font(.system(size: 14, weight: .medium))
            Spacer(minLength: Space.sm)
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
          }
          .foregroundStyle(Palette.accent)
          .padding(.horizontal, Space.md)
          .frame(minHeight: 40)
          .contentShape(.rect)
        }
        .buttonStyle(HoverRowStyle())
      }
      .frame(width: PopoverWidth.rich)
      .background(PopoverSurface.fill)
    }
  }

  private var sections: [(entry: HomeUsageLimit, account: ProviderUsage.Account)] {
    let all = app.catalog.usage.value ?? []

    return HomeUsageLimit.tightest(app).compactMap { entry in
      guard let account = all.first(where: { $0.providerId == entry.provider })?.account else { return nil }

      return (entry, account)
    }
  }

  @ViewBuilder private var limits: some View {
    let usage = app.catalog.usage
    let providers = sections

    if !providers.isEmpty {
      VStack(alignment: .leading, spacing: Space.sm) {
        ForEach(providers, id: \.entry.provider) { item in
          ProviderLimitGroup(entry: item.entry, account: item.account) { open(item.entry.provider) }
        }
      }
      .padding(.horizontal, Space.xs)
      .padding(.vertical, Space.xxs)
    } else if usage.value == nil && usage.loading || usage.value?.contains(where: \.loading) == true {
      VStack(alignment: .leading, spacing: Space.sm) {
        ForEach(0..<2, id: \.self) { index in bone.ghost(index, label: index == 0 ? "Reading usage" : nil) }
      }
      .padding(.horizontal, Space.xs)
      .padding(.vertical, Space.xxs)
    } else if let problem = usage.problem {
      UsageProblem(text: problem) { Task { await app.catalog.loadUsage() } }.padding(.horizontal, Space.xs)
    } else if usage.value?.contains(where: { $0.account != nil }) == true {
      PopoverNote("No account reports its limits yet.")
    } else {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text("No model account is signed in.").foregroundStyle(Palette.muted)
        Button("Sign in under Providers") {
          settings.page = "Providers"
          app.showSettings()
        }
        .buttonStyle(.plain)
        .foregroundStyle(Palette.accent)
        .pointerStyle(.link)
      }
      .font(.system(size: 13))
      .padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
    }
  }

  private var bone: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Circle().fill(Palette.text.opacity(0.06)).frame(width: 16, height: 16)
        Text("Anthropic").font(.system(size: 13.5, weight: .semibold))
      }
      .padding(.horizontal, Space.xs)

      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text("Weekly").font(.system(size: 14))
          Spacer(minLength: Space.xs)
          Text("50%").font(.mono(13.5, weight: .semibold))
        }
        SegmentedBar(fraction: 0.5, tint: Palette.border)
        Text("Resets Mon 3:25 PM").font(.system(size: 12))
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.sm)
      .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: Space.sm, style: .continuous))
    }
    .foregroundStyle(Palette.muted)
  }
}

private struct ProviderLimitGroup: View {
  let entry: HomeUsageLimit
  let account: ProviderUsage.Account
  let open: () -> Void

  var body: some View {
    let windows = account.limits ?? []
    let readings = account.readings ?? []

    VStack(alignment: .leading, spacing: Space.xs) {
      Button(action: open) {
        HStack(spacing: Space.xs) {
          ProviderMark(provider: entry.provider, size: 16)
          Text(entry.label).font(.system(size: 13.5, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          Spacer(minLength: Space.xs)
          if let name = account.accountName {
            Text(name).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
          }
        }
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs)
        .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle())
      .accessibilityAddTraits(.isHeader)

      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(windows.enumerated()), id: \.offset) { index, limit in
          if index > 0 { hairline }
          PopoverLimitWindow(limit: limit)
        }

        ForEach(Array(readings.enumerated()), id: \.offset) { index, reading in
          if !windows.isEmpty || index > 0 { hairline }
          HStack(alignment: .firstTextBaseline) {
            Text(reading.label).font(.system(size: 14)).foregroundStyle(Palette.text)
            Spacer(minLength: Space.xs)
            Text(reading.valueLabel).font(.mono(13, weight: .semibold)).foregroundStyle(Palette.text)
          }
          .padding(.horizontal, Space.md)
          .padding(.vertical, Space.sm)
        }

        if let banked = account.banked {
          if !windows.isEmpty || !readings.isEmpty { hairline }
          Text(banked.label)
            .font(.mono(12))
            .foregroundStyle(Palette.muted)
            .padding(.horizontal, Space.md)
            .padding(.vertical, Space.sm)
        }
      }
      .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: Space.sm, style: .continuous))
    }
  }

  private var hairline: some View {
    Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1).padding(.horizontal, Space.md)
  }
}

private struct PopoverLimitWindow: View {
  let limit: ProviderUsage.Limit

  var body: some View {
    let tint = RingChip.usage(limit.percentage)

    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
        HStack(spacing: 6) {
          Image(systemName: limit.window.symbol).font(.system(size: 12)).foregroundStyle(Palette.muted).frame(
            width: 14)
          Text(limit.windowName).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        }

        Spacer(minLength: Space.xs)

        if let percent = limit.percentage {
          Text(UsagePercent.text(percent)).font(.mono(13.5, weight: .semibold)).foregroundStyle(tint)
        } else {
          Text("Not reported").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }

      if let percent = limit.percentage {
        SegmentedBar(fraction: percent / 100, tint: tint).accessibilityHidden(true)
      }

      VStack(alignment: .leading, spacing: 2) {
        Text(limit.resets)
        if let amount = limit.amountLabel { Text(amount) }
      }
      .font(.system(size: 12))
      .foregroundStyle(Palette.dim)
      .lineLimit(1)
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, 10)
    .accessibilityElement(children: .combine)
  }
}
