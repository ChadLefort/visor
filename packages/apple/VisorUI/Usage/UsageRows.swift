#if os(iOS)
  import SwiftUI
  import VisorKit

  struct UsageAccountRows: View {
    let usage: ProviderUsage

    var body: some View {
      if usage.isStale {
        TimelineView(.periodic(from: .now, by: 30)) { context in
          if let stale = usage.staleNotice(now: context.date) {
            Label(stale, systemImage: "clock.badge.exclamationmark")
              .font(.footnote)
              .foregroundStyle(Palette.yellow)
          }
        }
      }

      if let notice = usage.notice {
        Text(notice.text).font(.subheadline).foregroundStyle(notice.problem ? Palette.red : Palette.muted)
      }

      if let account = usage.account {
        if account.needsSignIn, let provider = usage.providerId {
          UsageSignIn(provider: provider, account: account)
        }

        ForEach(Array((account.limits ?? []).enumerated()), id: \.offset) { _, limit in
          UsageWindowRow(limit: limit)
        }

        ForEach(Array((account.readings ?? []).enumerated()), id: \.offset) { _, reading in
          LabeledContent(reading.label) {
            Text(reading.valueLabel).font(.mono(14, weight: .medium)).foregroundStyle(Palette.text)
          }
        }

        if let banked = account.banked {
          Text(banked.label).font(.mono(13)).foregroundStyle(Palette.muted)
        }
      }
    }
  }

  struct UsageWindowRow: View {
    let limit: ProviderUsage.Limit

    var body: some View {
      let tint = RingChip.usage(limit.percentage)

      VStack(alignment: .leading, spacing: 8) {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Label {
            Text(limit.windowName).foregroundStyle(Palette.text)
          } icon: {
            Image(systemName: limit.window.symbol).font(.footnote).foregroundStyle(Palette.muted)
          }
          .labelStyle(UsageWindowLabel())
          .lineLimit(1)

          Spacer(minLength: 8)

          if let percent = limit.percentage {
            Text(UsagePercent.text(percent)).font(.mono(15, weight: .semibold)).foregroundStyle(tint)
          } else {
            Text("Not reported").font(.subheadline).foregroundStyle(Palette.muted)
          }
        }

        if let percent = limit.percentage {
          SegmentedBar(fraction: percent / 100, tint: tint)
            .accessibilityHidden(true)
        }

        let notes = [limit.resetText ?? "Reset time unavailable", limit.amountLabel].compactMap { $0 }

        if !notes.isEmpty {
          VStack(alignment: .leading, spacing: 2) {
            ForEach(notes, id: \.self) { Text($0) }
          }
          .font(.footnote)
          .foregroundStyle(Palette.dim)
        }
      }
      .padding(.vertical, 6)
      .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
      .accessibilityElement(children: .combine)
    }
  }

  private struct UsageWindowLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
      HStack(spacing: 6) {
        configuration.icon.frame(minWidth: 16)
        configuration.title
      }
    }
  }

  private struct UsageSignIn: View {
    @Environment(AppModel.self) private var app: AppModel?
    @State private var logins = ModelLogins()
    let provider: String
    let account: ProviderUsage.Account

    var body: some View {
      Button("Sign in", systemImage: "person.badge.key") {
        guard let app else { return }

        Task { await logins.signInAgain(provider, account, in: app) }
      }
      .disabled(app == nil || logins.starting)
      .sheet(item: $logins.chosen, onDismiss: closed) { provider in
        ModelLoginSheet(logins: logins, provider: provider)
      }
    }

    private func closed() {
      guard let app else { return }

      Task { await logins.dismissed(app) }
    }
  }

  struct UsageProviderHeader: View {
    let provider: String?
    let label: String
    var account: String?

    var body: some View {
      HStack(spacing: 8) {
        if let provider { ProviderMark(provider: provider, size: 16) }
        Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
        Spacer(minLength: 8)

        if let account { Text(account).font(.footnote).foregroundStyle(Palette.dim).lineLimit(1) }
      }
      .textCase(nil)
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
    }
  }
#endif
