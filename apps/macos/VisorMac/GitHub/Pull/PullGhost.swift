import SwiftUI
import VisorKit

struct PullGhost: View {
  let repository: String
  let number: Int
  let tab: PullView.Tab

  var body: some View {
    if tab == .conversation {
      DetailPage {
        top
      } main: {
        FeedCardGhost(action: "opened this pull request", wave: 1)
        FeedCardGhost(action: "commented", wave: 3)
        FeedCardGhost(action: "commented", wave: 5)
      } aside: {
        BoardCard(symbol: nil, title: "Reviewers") { BoardCardGhostRows(count: 2, wave: 4) }
        BoardCard(symbol: nil, title: "Labels") { BoardCardGhostRows(count: 1, wave: 6) }
        BoardCard(symbol: nil, title: "Checks") { BoardCardGhostRows(count: 1, wave: 7) }
      }
    } else {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        top

        VStack(spacing: 0) {
          if tab == .files {
            Color.clear.frame(height: 56)
              .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
            Color.clear.overlay(alignment: .top) { DiffGhost(label: "Loading the diff") }.clipped()
          } else {
            BoardCardGhostRows(count: 5, wave: 1)
          }
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .boardCard()
      }
      .detailColumn(bottom: Space.lg)
    }
  }

  private var top: some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      PullCrumbs(repository: repository, number: number)

      DetailHeading(reference: number.issueReference, title: GhostSamples.line(0)) {
        Text("Open  someone wants to merge ghost-branch into main  +10 −2").lineLimit(1)
      }
      .ghost(0, label: "Loading the pull request")

      UnderlineTabs(
        label: "Pull request sections", selection: .constant(tab),
        choices: PullView.Tab.allCases.map { .init(value: $0, title: $0.rawValue, symbol: $0.symbol) }
      )
      .padding(.top, Space.xxs)
    }
  }
}

struct PullCrumbs: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int

  var body: some View {
    PageCrumbs(
      root: "GitHub", open: { app.show(Place.github.path) }, middle: Text(repository).font(.mono(14)),
      current: Text(number.issueReference))
  }
}
