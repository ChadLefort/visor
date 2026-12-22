import SwiftUI
import VisorKit

struct PullLineCommentSheet: View {
  @Environment(\.dismiss) private var dismiss
  let comment: GithubReviewComment
  let save: (GithubReviewComment) -> Void
  @State private var text: String
  @FocusState private var typing: Bool

  init(comment: GithubReviewComment, save: @escaping (GithubReviewComment) -> Void) {
    self.comment = comment
    self.save = save
    _text = State(initialValue: comment.body)
  }

  private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Comment on this line", text: $text, axis: .vertical)
            .lineLimit(4...12)
            .focused($typing)
        } footer: {
          Text("It goes with your next review.")
        }
        .listRowBackground(Palette.panel)
      }
      .formStyle(.grouped)
      .listScreen()
      .navigationTitle(comment.side == .old ? "Old line \(comment.line)" : "Line \(comment.line)")
      .navigationSubtitle(comment.path)
      .inlineBarTitle()
      .barItems {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save") {
            var saved = comment

            saved.body = trimmed
            save(saved)
            dismiss()
          }
          .glassButton(prominent: true)
          .disabled(trimmed.isEmpty)
          .accessibilityIdentifier("pull-line-comment-save")
        }
      }
      .onAppear { typing = true }
    }
    .drawer()
  }
}

struct PendingCommentCard: View {
  let comment: GithubReviewComment
  let edit: () -> Void
  let delete: () -> Void

  var body: some View {
    PendingComment(comment: comment, edit: edit, delete: delete)
      .padding(12)
      .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
      .panel(radius: 12)
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.yellow.opacity(0.4)))
      .padding(.horizontal, 12)
      .padding(.vertical, 6)
  }
}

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
