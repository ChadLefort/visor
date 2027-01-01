import SwiftUI
import VisorKit

struct NewChatPage: View {
  var project: Project?
  var draft = ComposerDraft()
  @Environment(AppModel.self) private var app
  @Environment(\.vimCovered) private var covered
  @State private var composer = HomeSizes.restingComposer
  @State private var words: CGFloat = 0

  var body: some View {
    GeometryReader { pane in
      let width = HomeGridLayout.width(in: pane.size.width)
      let sizes = HomeSizes([], in: pane.size, width: width, summary: project == nil ? 1 : 2)

      let room = pane.size.height - composer - HomeSizes.foot - HomeSizes.top - HomeSizes.bottom
      let mark = sizes.eye - sizes.lift(over: composer) + sizes.title
      let marked = words + mark <= room
      let worded = words <= room

      VStack(spacing: 0) {
        greeting(sizes, marked: marked)
          .fixedSize(horizontal: false, vertical: true)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height - (marked ? mark : 0)
          } action: {
            words = $0
          }
          .opacity(worded ? 1 : 0)
          .allowsHitTesting(worded)
          .accessibilityHidden(!worded)
          .homePage(width: width, height: 0)
          .frame(minHeight: 0, maxHeight: .infinity)

        HomeComposer(project: project, draft: draft) { composer = $0 }
      }
    }
  }

  private func greeting(_ sizes: HomeSizes, marked: Bool) -> some View {
    HomeGreeting(gaps: sizes.greeting, marked: marked) {
      HomeEye(eye: app.homeEye, covered: covered, size: sizes.eye, lift: sizes.lift(over: composer))
    } summary: {
      Text(project.map { "What are we working on in \($0.name)?" } ?? "What are we working on?")
        .font(HomeSizes.summary)
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)

      if let project {
        HStack(spacing: Space.xs) {
          ProjectIcon(project: project, size: 16)

          Text(project.path).font(.mono(.note)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
        }
        .help(project.path)
        .accessibilityElement(children: .combine)
      }
    }
    .zIndex(app.start.flying ? 1 : 0)
  }
}
