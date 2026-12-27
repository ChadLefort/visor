import SwiftUI
import VisorKit

struct GitHubText: View {
  let text: String
  let images: ImagePolicy

  var body: some View { Sections(sections: GitHubHTML.sections(text), images: images) }

  private struct Sections: View {
    let sections: [GitHubHTML.Section]
    let images: ImagePolicy

    var body: some View {
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array(sections.enumerated()), id: \.offset) { _, section in
          switch section {
          case .text(let text): MarkdownText(text: text, images: images)
          case .details(let summary, let open, let sections):
            Folded(summary: summary, sections: sections, images: images, expanded: open)
          }
        }
      }
    }
  }

  private struct Folded: View {
    let summary: String
    let sections: [GitHubHTML.Section]
    let images: ImagePolicy
    // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
    @State var expanded: Bool

    var body: some View {
      DisclosureGroup(isExpanded: $expanded.animation(.snappy)) {
        Sections(sections: sections, images: images).padding(.top, 4)
      } label: {
        MarkdownText(text: summary, plain: true)
          #if os(macOS)
            // oxlint-disable-next-line visor/comments -- selectable SwiftUI text takes the clicks of a button around it
            // The words can be selected, which would take the click that folds them.
            .allowsHitTesting(false)
          #endif
      }
      #if os(macOS)
        .foldsFromLabel()
      #endif
      .tint(Palette.dim)
    }
  }
}
