import SwiftUI

struct ConfirmSheet<Content: View>: View {
  let title: String
  let confirm: String
  let pending: String
  let submission: Submission
  var ready = true
  let action: () -> Void
  @ViewBuilder let content: Content
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    DeskSheet(title, width: 500) {
      content

      if let problem = submission.problem {
        Text(problem).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
      }
    } actions: {
      Button("Cancel") { dismiss() }
      Button(submission.sending ? pending : confirm, action: action)
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(!ready)
    }
    .disabled(submission.sending)
  }
}
