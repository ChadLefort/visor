import SwiftUI
import VisorKit

struct OverviewView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let show: (BotPage.Tab) -> Void
  let open: (Connector) -> Void

  private var overview: Cached<BotOverview> { app.queries[BotService.overview] }

  var body: some View {
    OverviewScroll(refresh: { await overview.refresh() }) {
      OverviewWatch(
        words: overview.value?.watch, loading: overview.loading, canCheck: overview.value?.canCheck == true, open: open)

      if let overview = overview.value {
        if !overview.day.rows.isEmpty { OverviewDay(day: overview.day) }

        BotColumns {
          OverviewDid(events: overview.did)
        } side: {
          OverviewNext(planned: overview.next) { show(.crons) }
          OverviewConnected(open: open) { show(.connectors) }
        }
      } else if let problem = overview.problem {
        Text(problem).font(.desk(.body)).foregroundStyle(Palette.muted)
        Button("Try again") { Task { await overview.refresh() } }.buttonStyle(BoardButtonStyle())
      } else {
        OverviewCardGhosts()
      }
    }
    .task { await overview.watch(seen: window.seen) }
  }
}

struct OverviewGhost: View {
  var body: some View {
    OverviewScroll {
      OverviewWatch(words: nil, loading: true, canCheck: false) { _ in }
      OverviewCardGhosts()
    }
  }
}

private struct OverviewScroll<Content: View>: View {
  var refresh: (@MainActor () async -> Void)?
  @ViewBuilder let content: Content

  var body: some View {
    PageScroll(refresh: refresh) {
      VStack(alignment: .leading, spacing: Space.lg) { content }
        .pageColumn(width: .infinity, side: Space.lg, top: Space.lg)
    }
  }
}

private struct OverviewCardGhosts: View {
  var body: some View {
    BotColumns {
      BotCard("What it did") { GhostRows(label: "Loading what Visor is up to", count: 5) }
    } side: {
      BotCard("Up next") { GhostRows(label: "Loading what's next", count: 3) }
    }
  }
}

struct BotCard<Content: View, Accessory: View>: View {
  let title: String
  let content: Content
  let accessory: Accessory

  init(
    _ title: String, @ViewBuilder content: () -> Content, @ViewBuilder accessory: () -> Accessory = { EmptyView() }
  ) {
    self.title = title
    self.content = content()
    self.accessory = accessory()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .firstTextBaseline, spacing: Space.md) {
        Text(title).font(.desk(.heading, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.xs)
        accessory
      }

      content
    }
    .padding(.horizontal, Space.xl)
    .padding(.vertical, Space.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }
}
