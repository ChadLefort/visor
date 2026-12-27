import SwiftUI
import VisorKit

struct PullGhost: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let number: Int
  let tab: PullView.Tab

  private static let label = "Loading the pull request"

  var body: some View {
    let listed = listed

    // oxlint-disable-next-line visor/comments -- AppKit takes a page's smallest height as the window's, and text at no width is very tall
    // Outside a scroll view the title would push the whole window up without a fixed space around it.
    FilledSpace(anchor: .top) {
      if tab == .conversation {
        DetailPage {
          top(listed)
        } main: {
          FeedCardGhost(action: "opened this pull request", wave: 1, label: Self.label)
          FeedCardGhost(action: "commented", wave: 3)
          FeedCardGhost(action: "commented", wave: 5)
        } aside: {
          BoardCard(symbol: nil, title: "Reviewers") { BoardCardGhostRows(count: 2, wave: 4) }
          BoardCard(symbol: nil, title: "Labels") { BoardCardGhostRows(count: 1, wave: 6) }

          if let stack = listed?.stack {
            BoardCard(symbol: nil, title: "Stack \(stack.number.issueReference)") {
              BoardCardGhostRows(count: stack.size, wave: 7)
            }
          }

          BoardCard(symbol: nil, title: "Checks") { BoardCardGhostRows(count: 1, wave: 8) }
        }
      } else {
        VStack(alignment: .leading, spacing: DesktopPage.gap) {
          top(listed)

          VStack(spacing: 0) {
            if tab == .files {
              Color.clear.frame(height: 56)
                .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
              Color.clear.overlay(alignment: .top) { DiffGhost(label: Self.label) }.clipped()
            } else {
              BoardCardGhostRows(label: Self.label, count: 5, wave: 1)
            }
          }
          .frame(maxHeight: .infinity, alignment: .top)
          .boardCard()
        }
        .detailColumn(bottom: Space.lg)
      }
    }
  }

  private var listed: GithubPull? {
    if let detail = app.queries[GitHubService.pull(repository, number)].value { return detail.pull }

    let lists = app.queries[GitHubService.overview].value

    return ((lists?.every ?? []) + (lists?.open.authored ?? []) + (lists?.open.reviewing ?? []))
      .first { $0.repository == repository && $0.number == number }
  }

  private func top(_ listed: GithubPull?) -> some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      PullCrumbs(repository: repository, number: number)

      if let listed {
        PullHeading(
          pull: listed, part: listed.stack.map { PullStackPart(stack: $0.number, position: $0.position, size: $0.size) }
        ) {
          PullStatePill(pull: listed, chevron: listed.editable == true && listed.state != .merged)
        } actions: {
          PullActions(pull: listed)
        }
        .allowsHitTesting(false)
      } else {
        DetailHeading(reference: number.issueReference, title: GhostSamples.line(0)) {
          Text("Open  someone wants to merge ghost-branch into main  +10 −2").lineLimit(1)
        }
        .ghost()
      }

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
      root: "GitHub", open: { app.show(Place.github.path) }, middle: Text(repository).font(.mono(.row)),
      current: Text(number.issueReference))
  }
}
