import SwiftUI
import VisorKit

struct GhostFirst<Page: View, Ghost: View>: View {
  @ViewBuilder let page: () -> Page
  @ViewBuilder let ghost: () -> Ghost
  @Environment(\.launchFrames) private var launch
  @State private var built = false

  var body: some View {
    if built || !launch.opened(.overlays) {
      page().onAppear { built = true }
    } else {
      ghost().followsGhost().background { AfterFrames(count: 1) { built = true } }
    }
  }
}

struct PageGhost: View {
  let route: Route
  @State private var drag = BoardDrag()

  var body: some View {
    Group {
      switch route {
      case .conversation, .linked: TranscriptGhost().transcriptRoom()
      case .jira: board
      default: rows
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private var board: some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      PlaceHeader(mark: BrandMark.jira.image, tint: Palette.blue, title: "Jira") {
      } actions: {
      }
      .padding(.horizontal, Space.lg)
      .padding(.top, DesktopPage.top)

      JiraBoardGhost(board: nil, drag: drag).padding(.top, ControlHeight.regular + DesktopPage.gap)
    }
  }

  private var rows: some View {
    VStack(alignment: .leading, spacing: DesktopPage.gap) {
      Text(GhostSamples.line(2)).font(.system(size: 22, weight: .semibold)).frame(minHeight: ControlHeight.regular)

      ForEach(0..<3, id: \.self) { card in
        VStack(alignment: .leading, spacing: 0) {
          ForEach(0..<4, id: \.self) { row in
            GhostLines(index: card * 4 + row)
              .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
              .padding(.horizontal, Space.md)
          }
        }
        .boardCard()
      }
    }
    .padding(.horizontal, Space.lg)
    .padding(.top, DesktopPage.top)
    .ghost(label: "Loading the page")
  }
}
