import SwiftUI
import VisorKit

@Observable
final class UsageSpot {
  static let shared = UsageSpot()

  var range = UsageRange.standard
  private(set) var provider: String?
  private var forward: String?

  var history: PageHistory? {
    if provider != nil {
      return PageHistory(canGoBack: true, canGoForward: false, back: leave, forward: {})
    }

    return forward.map { next in
      PageHistory(canGoBack: false, canGoForward: true, back: {}, forward: { [self] in open(next) })
    }
  }

  func open(_ next: String?) {
    forward = nil
    provider = next
  }

  func leave() {
    forward = provider
    provider = nil
  }
}

struct UsagePage: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  @Bindable private var spot = UsageSpot.shared
  private var history: Cached<UsageHistory> { app.queries[UsageService.history(spot.range)] }

  var body: some View {
    Group {
      if let provider = spot.provider {
        UsageProviderPage(provider: provider, range: $spot.range, back: spot.leave)
          .onExitCommand(perform: spot.leave)
      } else {
        overview
      }
    }
    .pageTitle("Usage")
    .animation(DeskMotion.enter, value: spot.provider)
    .paneValue(\.pageHistory, spot.history)
  }

  private var overview: some View {
    let usage = (app.catalog.usage.value ?? []).filter(\.shownOnUsage)
    let accounts = UsageAccounts(app)
    let reading = history.loading && history.value == nil || accounts.loading && usage.isEmpty
    let cards = UsageCard.all(limits: usage, history: history.value)

    return PageScroll(refresh: {
      await accounts.refresh?()
      await load()
    }) {
      VStack(alignment: .leading, spacing: Space.lg) {
        UsageHeader(
          title: "Usage", detail: UsageCard.detail(cards, accounts) ?? (reading ? " " : nil), range: $spot.range,
          refresh: UsageHeader.Refresh(busy: accounts.busy) {
            await accounts.refresh?()
            await load()
          })

        if let value = history.value {
          UsageTotals(totals: UsageTotal.overview(value, days: spot.range.days))
          spendChart(value)
          UsageSource(note: value.note)
        } else if let problem = history.problem, !history.loading {
          UsageProblem(text: problem) { Task { await load() } }
        } else {
          UsageSpendGhost()
        }

        UsageProviderCards(cards: cards, reading: reading, days: spot.range.days, open: spot.open)
      }
      .usagePage()
    }
    .task(id: spot.range) { await follow() }
  }

  private func load() async { await history.refresh() }

  private func follow() async { await history.watch(seen: window.seen) }

  private func spendChart(_ value: UsageHistory) -> some View {
    UsageDailyChart(
      title: "Spend over time", days: value.days, series: UsageSeries.providers(value), look: .bars,
      format: UsageScale.cost)
  }
}

struct UsageGhost: View {
  @Environment(AppModel.self) private var app
  private let spot = UsageSpot.shared

  var body: some View {
    if let provider = spot.provider {
      UsageProviderGhost(provider: provider, range: spot.range)
    } else {
      overview
    }
  }

  private var overview: some View {
    let limits = (app.catalog.usage.value ?? []).filter(\.shownOnUsage)
    let history = app.queries[UsageService.history(spot.range)].value
    let cards = UsageCard.all(limits: limits, history: history)

    return ScrollView {
      VStack(alignment: .leading, spacing: Space.lg) {
        UsageHeader(
          title: "Usage", detail: UsageCard.detail(cards, UsageAccounts(app)) ?? " ", range: .constant(spot.range),
          refresh: UsageHeader.Refresh(busy: false) {})

        if let history {
          UsageTotals(totals: UsageTotal.overview(history, days: spot.range.days))
          UsageDailyChart.ghost(title: "Spend over time")
        } else {
          UsageSpendGhost()
        }

        UsageProviderCards(
          cards: cards, reading: history == nil, days: spot.range.days, charts: false, open: { _ in })
      }
      .usagePage()
    }
    .scrollEdgeFades()
  }
}

private struct UsageSpendGhost: View {
  var body: some View {
    UsageTotals.ghost(["Spend", "Tokens", "Cache hits", "Top model"])
    UsageDailyChart.ghost(title: "Spend over time")
  }
}

struct UsageHeader<Lead: View>: View {
  struct Refresh {
    let busy: Bool
    let run: () async -> Void
  }

  let title: String
  var detail: String?
  @Binding var range: UsageRange
  let refresh: Refresh
  @ViewBuilder var lead: Lead

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(alignment: .center, spacing: Space.md) {
        heading
        Spacer(minLength: Space.md)
        controls
      }

      VStack(alignment: .leading, spacing: Space.md) {
        heading
        controls
      }
    }
  }

  private var heading: some View {
    HStack(alignment: .center, spacing: Space.md) {
      lead

      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(title).font(.desk(.page, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          .accessibilityAddTraits(.isHeader)

        if let detail { Text(detail).font(.desk(.row)).foregroundStyle(Palette.muted).lineLimit(1) }
      }
    }
  }

  private var controls: some View {
    HStack(spacing: Space.sm) {
      DeskSegments(label: "Range", selection: $range, choices: UsageRange.all.map { ($0, "\($0.days) days") })

      Button("Refresh usage", systemImage: "arrow.clockwise") { Task { await refresh.run() } }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .disabled(refresh.busy)
        .hint("Refresh usage")
    }
  }
}

extension UsageHeader where Lead == EmptyView {
  init(title: String, detail: String?, range: Binding<UsageRange>, refresh: Refresh) {
    self.init(title: title, detail: detail, range: range, refresh: refresh) { EmptyView() }
  }
}

struct UsageSource: View {
  let note: String?

  var body: some View {
    if let note {
      Text(note).font(.desk(.row)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
    }
  }
}

struct UsageNote: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.desk(.row))
      .foregroundStyle(Palette.muted)
      .padding(Space.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
      .boardCard()
  }
}

struct UsageProblem: View {
  let text: String
  let retry: () -> Void

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 9) {
      Image(systemName: "exclamationmark.circle").font(.system(size: 15))
      Text(text).frame(maxWidth: .infinity, alignment: .leading).fixedSize(horizontal: false, vertical: true)
      Button(action: retry) {
        Label("Try again", systemImage: "arrow.up.right").labelStyle(TrailingIconLabel())
      }
      .buttonStyle(.plain)
      .foregroundStyle(Palette.accent)
      .pointerStyle(.link)
    }
    .font(.desk(.body))
    .foregroundStyle(Palette.red)
    .padding(Space.sm)
    .background(Palette.red.opacity(0.03), in: .rect(cornerRadius: 8))
    .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.red.opacity(0.22)) }
    .accessibilityElement(children: .combine)
  }
}

private struct TrailingIconLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 6) {
      configuration.title
      configuration.icon.font(.system(size: 12, weight: .semibold))
    }
  }
}

extension View {
  func usagePage(top: CGFloat = Space.xl) -> some View { modifier(UsagePageFrame(top: top)) }
}

private struct UsagePageFrame: ViewModifier {
  let top: CGFloat
  @Environment(\.desktopLayout) private var desktopLayout
  @State private var pane: CGFloat = 0

  func body(content: Content) -> some View {
    let width = desktopLayout.pageWide

    content
      .frame(maxWidth: width)
      .padding(.horizontal, PageColumn.margin(in: pane, width: width, side: Space.lg))
      .padding(.top, top)
      .padding(.bottom, Space.pageBottom)
      .frame(maxWidth: .infinity)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        pane = $0
      }
  }
}
