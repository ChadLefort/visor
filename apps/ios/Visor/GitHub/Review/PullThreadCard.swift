import SwiftUI
import VisorKit

struct PullThreadCard: View {
  let thread: GithubThread
  let images: ImagePolicy
  let changing: Bool
  let resolve: (Bool) -> Void
  let reply: (String) async -> Bool
  @State private var opened = false
  @State private var draft = ""

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if thread.resolved {
        Button {
          withAnimation(.snappy) { opened.toggle() }
        } label: {
          HStack(spacing: 6) {
            Image(systemName: opened ? "chevron.down" : "chevron.right").font(.caption.weight(.semibold))
            Text("Resolved").font(.caption.weight(.semibold))
          }
          .foregroundStyle(Palette.green)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(opened ? "Expanded" : "Collapsed")
      }

      if !thread.resolved || opened {
        comments

        if thread.replyable == true {
          ReplyField(prompt: "Reply", text: $draft, boxed: true) { await reply(draft) }
        }

        if thread.resolvable == true, !thread.resolved {
          Button("Resolve", systemImage: "checkmark.circle") { resolve(true) }
            .glassButton()
            .controlSize(.small)
            .disabled(changing)
        } else if thread.unresolvable == true, thread.resolved {
          Button("Unresolve", systemImage: "arrow.uturn.backward") { resolve(false) }
            .glassButton()
            .controlSize(.small)
            .disabled(changing)
        }
      }
    }
    .padding(12)
    .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
    .panel(radius: 12)
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
  }

  private var comments: some View {
    ForEach(Array(thread.comments.enumerated()), id: \.offset) { _, comment in
      VStack(alignment: .leading, spacing: 4) {
        HStack(spacing: 6) {
          PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 20)
          Text(comment.author).font(.caption.weight(.semibold))
          Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.caption).foregroundStyle(Palette.dim)
        }

        GitHubText(text: comment.body, images: images)
      }
    }
  }
}
