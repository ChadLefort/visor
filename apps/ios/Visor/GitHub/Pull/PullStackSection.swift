import SwiftUI
import VisorKit

struct PullStackSection: View {
  let repository: String
  let number: Int
  let stack: GithubStack

  var body: some View {
    Text("Stack \(stack.number.issueReference)").cardTitle()

    SwipeCard(inset: 46) {
      ForEach(stack.pulls.reversed()) { part in
        let current = part.number == number

        NavigationLink(value: Route.pull(repository, part.number)) {
          HStack(spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
              StackStep { Text("\(part.position)").font(.mono(11, weight: .bold)) }
                .accessibilityLabel("Part \(part.position) of \(stack.pulls.count)")
              PullIcon(part: part).padding(.top, 1)
              VStack(alignment: .leading, spacing: 2) {
                Text(part.title).foregroundStyle(current ? Palette.accent : Palette.text).lineLimit(2)
                let branch = Text(part.branch).font(.mono(11))

                Text("\(part.number.issueReference) · \(branch)")
                  .font(.caption).foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.middle)
              }
            }

            Spacer(minLength: 0)

            if !current { RowChevron() }
          }
        }
        .buttonStyle(CardRowStyle())
        .disabled(current)
        .accessibilityAddTraits(current ? .isSelected : [])
      }

      HStack(spacing: 10) {
        StackStep { Image(systemName: "arrow.triangle.branch").font(.system(size: 10, weight: .semibold)) }
        Text(stack.base).font(.mono(12)).foregroundStyle(Palette.muted)
      }
      .cardRowSurface()
      .accessibilityElement(children: .combine)
      .accessibilityLabel("Based on \(stack.base)")
    }
  }
}
