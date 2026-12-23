import SwiftUI
import VisorKit

struct PullComments: View {
  let comments: [GithubComment]
  let images: ImagePolicy
  @State private var toggled: Set<Int> = []

  var body: some View {
    Text("Conversation").cardTitle()

    SwipeCard(inset: 16) {
      ForEach(Array(comments.enumerated()), id: \.offset) { offset, comment in
        let folded = (comment.collapsed == true) != toggled.contains(offset)

        VStack(alignment: .leading, spacing: 8) {
          Button {
            withAnimation(.snappy) {
              if toggled.contains(offset) { toggled.remove(offset) } else { toggled.insert(offset) }
            }
          } label: {
            HStack(spacing: 8) {
              PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 24)
              Text(comment.author).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
              if let review = comment.review {
                Text(review.label).font(.caption.weight(.semibold)).foregroundStyle(review.tint)
              }
              Spacer()
              Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
              Image(systemName: folded ? "chevron.right" : "chevron.down").font(.caption.weight(.semibold))
                .foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .accessibilityValue(folded ? "Collapsed" : "Expanded")

          if !folded {
            GitHubText(text: comment.body, images: images)
          }
        }
        .padding(.vertical, 4)
        .cardRowSurface()
      }
    }
  }
}
