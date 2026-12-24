import SwiftUI
import VisorKit

struct NewChatPage: View {
  var project: Project?
  @Environment(AppModel.self) private var app
  @Environment(\.vimCovered) private var covered
  @State private var composer = HomeSizes.restingComposer

  var body: some View {
    GeometryReader { pane in
      let width = HomeGridLayout.width(in: pane.size.width)
      let sizes = HomeSizes([], in: pane.size, width: width, composer: composer, summary: project == nil ? 1 : 2)

      VStack(spacing: 0) {
        ScrollView {
          greeting(sizes)
            .homePage(width: width, height: max(0, pane.size.height - composer - HomeSizes.foot))
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollEdgeFades()

        HomeComposer(height: $composer, project: project)
      }
    }
  }

  private func greeting(_ sizes: HomeSizes) -> some View {
    HomeGreeting(gaps: sizes.greeting) {
      HomeEye(eye: app.homeEye, covered: covered, size: sizes.eye, lift: sizes.lift, words: sizes.words)
    } summary: {
      Text(project.map { "What are we working on in \($0.name)?" } ?? "What are we working on?")
        .font(HomeSizes.summary)
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)

      if let project {
        HStack(spacing: Space.xs) {
          ProjectIcon(project: project, size: 16)

          Text(project.path).font(.mono(13)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
        }
        .help(project.path)
        .accessibilityElement(children: .combine)
      }
    }
    .zIndex(app.start.flying ? 1 : 0)
  }
}
