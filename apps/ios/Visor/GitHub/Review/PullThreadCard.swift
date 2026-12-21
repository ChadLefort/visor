import SwiftUI
import VisorKit

struct PullThreadCard: View {
  let thread: GithubThread
  let images: ImagePolicy
  let changing: Bool
  let resolve: (Bool) -> Void
  let reply: (String) async -> Bool

  var body: some View {
    PullThread(thread: thread, images: images, changing: changing, resolve: resolve, reply: reply)
      .padding(12)
      .containerRelativeFrame(.horizontal) { width, _ in width - 24 }
      .panel(radius: 12)
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
      .padding(.horizontal, 12)
      .padding(.vertical, 6)
  }
}

struct PullThread: View {
  let thread: GithubThread
  let images: ImagePolicy
  let changing: Bool
  let resolve: (Bool) -> Void
  let reply: (String) async -> Bool
  @State private var opened = false
  @State private var draft = ""
  @State private var sending = false
  @FocusState private var typing: Bool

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

        if thread.replyable == true { replyField }

        if thread.resolvable == true, !thread.resolved {
          Button("Resolve", systemImage: "checkmark.circle") { resolve(true) }
            .buttonStyle(.glass)
            .controlSize(.small)
            .disabled(changing)
        } else if thread.unresolvable == true, thread.resolved {
          Button("Unresolve", systemImage: "arrow.uturn.backward") { resolve(false) }
            .buttonStyle(.glass)
            .controlSize(.small)
            .disabled(changing)
        }
      }
    }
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

  private var replyField: some View {
    HStack(alignment: .bottom, spacing: 8) {
      TextField("Reply", text: $draft, axis: .vertical)
        .textFieldStyle(.plain)
        .lineLimit(1...8)
        .focused($typing)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(Palette.bg, in: .rect(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))

      Button("Send reply", systemImage: "arrow.up") {
        Task {
          sending = true

          if await reply(draft) {
            draft = ""
            typing = false
          }

          sending = false
        }
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.glassProminent)
      .buttonBorderShape(.circle)
      .tint(Palette.accent)
      .disabled(sending || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
  }
}
