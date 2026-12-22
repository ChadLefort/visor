import SwiftUI
import VisorKit

struct PendingComment: View {
  let comment: GithubReviewComment
  let edit: () -> Void
  let delete: () -> Void
  @State private var deleting = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 6) {
        Image(systemName: "text.bubble")
        Text("Goes with your review").font(.caption.weight(.semibold))
        Spacer()
        Button("Edit", systemImage: "pencil", action: edit).labelStyle(.iconOnly).hint("Edit")
        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
          .labelStyle(.iconOnly)
          .hint("Delete")
          .confirmationDialog("Delete this comment?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Delete comment", role: .destructive, action: delete)
          }
      }
      .foregroundStyle(Palette.yellow)
      .buttonStyle(.plain)

      Text(comment.body).foregroundStyle(Palette.text)
    }
  }
}
