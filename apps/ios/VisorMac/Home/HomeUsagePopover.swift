import SwiftUI
import VisorKit

struct HomeUsagePopover: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @State private var history = Resource<UsageHistory>()
  let open: (String?) -> Void

  var body: some View {
    let range = UsageRange.standard

    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Usage") {
        if let total = history.value?.totals.cost {
          Text("\(UsageLabels.cost(total)) · \(range.days) days").font(.mono(12)).foregroundStyle(Palette.muted)
        }
      }

      limits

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
        .padding(.horizontal, Space.sm)
        .frame(minHeight: 40)
        .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle(radius: Space.rowRadius))
    }
    .task { await history.load(app.client) { try await $0.usageHistory(range) } }
  }

  @ViewBuilder private var limits: some View {
    let usage = app.catalog.usage
    let rows = HomeUsageLimit.tightest(app)

    if !rows.isEmpty {
      ForEach(rows, id: \.provider) { row($0) }
    } else if usage.value == nil && usage.loading || usage.value?.contains(where: \.loading) == true {
      ForEach(0..<2, id: \.self) { index in bone.ghost(index, label: index == 0 ? "Reading usage" : nil) }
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
    HStack(spacing: Space.sm) {
      Circle().fill(Palette.text.opacity(0.06)).frame(width: 24, height: 24)
      VStack(alignment: .leading, spacing: 2) {
        Text("Anthropic").font(.system(size: 14, weight: .medium))
        Text("Weekly · 00%").font(.system(size: 12))
      }
      Spacer(minLength: 0)
    }
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.sm)
    .frame(minHeight: 52)
  }

  private func row(_ entry: HomeUsageLimit) -> some View {
    let spend = history.value?.providers.first { $0.provider == entry.provider }

    return Button {
      open(entry.provider)
    } label: {
      HStack(spacing: Space.sm) {
        UsageRing(percent: entry.percent)

        VStack(alignment: .leading, spacing: 2) {
          Text(entry.label).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.text)
          Text("\(entry.limit.windowName) · \(entry.limit.resets)").font(.system(size: 12)).foregroundStyle(Palette.dim)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

        if let spend { Text(UsageLabels.cost(spend.spend.cost)).font(.mono(12)).foregroundStyle(Palette.muted) }
      }
      .padding(.horizontal, Space.sm)
      .frame(minHeight: 52)
      .contentShape(.rect)
    }
    .buttonStyle(HoverRowStyle(radius: Space.rowRadius))
    .accessibilityElement(children: .combine)
  }
}
