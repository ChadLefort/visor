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
        DeskDivider()

        Button {
          open(nil)
        } label: {
          HStack {
            Text("Open Usage").font(.desk(.body, weight: .medium))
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
      .popoverSurface()
    }
  }

  private var sections: [(entry: HomeUsageLimit, usage: ProviderUsage)] {
    let all = app.catalog.usage.value ?? []

    return HomeUsageLimit.tightest(app).compactMap { entry in
      all.first { $0.providerId == entry.provider && $0.account != nil }.map { (entry, $0) }
    }
  }

  @ViewBuilder private var limits: some View {
    let usage = app.catalog.usage
    let providers = sections

    if !providers.isEmpty {
      VStack(alignment: .leading, spacing: Space.sm) {
        ForEach(providers, id: \.entry.provider) { item in
          ProviderLimitGroup(
            entry: item.entry, usage: item.usage,
            mark: providers.count > 1 ? UsageTone.of(item.entry.provider) : Palette.text
          ) { open(item.entry.provider) }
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
        Text(Sentences.shared.noModelAccount).foregroundStyle(Palette.muted)
        Button("Sign in under Providers") {
          settings.page = "Providers"
          app.showSettings()
        }
        .buttonStyle(.plain)
        .foregroundStyle(Palette.accent)
        .pointerStyle(.link)
      }
      .font(.desk(.note))
      .padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
    }
  }

  private var bone: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Circle().fill(Palette.text.opacity(0.06)).frame(width: 16, height: 16)
        Text("Anthropic").font(.desk(.body, weight: .semibold))
      }
      .padding(.horizontal, Space.xs)

      VStack(alignment: .leading, spacing: 5) {
        HStack(spacing: 10) {
          Text("Weekly").font(.desk(.body)).frame(width: 144, alignment: .leading)
          SegmentedBar(fraction: 0.5, tint: Palette.border)
          Text("50%").font(.mono(.body, weight: .medium)).frame(width: 56, alignment: .trailing)
        }
        .frame(minHeight: 21)

        Text("Resets Mon 3:25 PM").font(.desk(.note)).frame(minHeight: 20)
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
  let usage: ProviderUsage
  let mark: Color
  let open: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Button(action: open) {
        HStack(spacing: Space.xs) {
          ProviderMark(provider: entry.provider, size: 16, color: mark)
          Text(entry.label).font(.desk(.body, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          Spacer(minLength: Space.xs)
          if let name = usage.account?.accountName {
            Text(name).font(.desk(.note)).foregroundStyle(Palette.dim).lineLimit(1)
          }
        }
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs)
        .contentShape(.rect)
      }
      .buttonStyle(HoverRowStyle(radius: Space.xs))
      .accessibilityAddTraits(.isHeader)

      UsageLimitRows(usage: usage)
        .padding(.horizontal, Space.md)
        .padding(.vertical, Space.sm)
        .background(Palette.text.opacity(0.05), in: .rect(cornerRadius: Space.sm, style: .continuous))
    }
  }
}
