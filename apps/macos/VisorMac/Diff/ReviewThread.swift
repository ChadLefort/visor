import SwiftUI
import VisorKit

struct ReviewThread: View {
  let thread: GithubThread
  let images: ImagePolicy
  let changing: Bool
  let resolve: (Bool) -> Void
  var reply: ((String) async -> Bool)?
  @State private var opened = false

  private static let side = PageCard.side

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if thread.resolved, !opened {
        Button {
          DeskMotion.panel { opened = true }
        } label: {
          HStack(spacing: Space.xs) {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .semibold))
            Text("Resolved · \(thread.comments.count == 1 ? "1 comment" : "\(thread.comments.count) comments")")
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
          }
          .font(.desk(.body, weight: .medium))
          .foregroundStyle(Palette.green)
          .padding(.horizontal, Self.side)
          .frame(minHeight: 44)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue("Collapsed")
      } else {
        ForEach(Array(thread.comments.enumerated()), id: \.offset) { _, comment in
          VStack(alignment: .leading, spacing: Space.xs) {
            HStack(spacing: Space.xs) {
              PersonPhoto(name: comment.author, photo: comment.avatar, source: .github, size: 20)
              Text(comment.author).font(.desk(.row, weight: .semibold)).foregroundStyle(Palette.text)
              Text(ISO8601.date(comment.createdAt)?.ago ?? "").font(.desk(.body)).foregroundStyle(Palette.dim)
            }

            GitHubText(text: comment.body, images: images).font(.desk(.reading)).textSelection(.enabled)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Self.side)
          .padding(.vertical, Space.sm)
          .accessibilityElement(children: .contain)
        }

        if let reply { foot(reply) }
      }
    }
  }

  private func foot(_ reply: @escaping (String) async -> Bool) -> some View {
    HStack(spacing: Space.sm) {
      if thread.replyable == true { ReplyField(send: reply) } else { Spacer(minLength: 0) }

      ResolveThreadButton(thread: thread, changing: changing, resolve: resolve)
    }
    .padding(.horizontal, Self.side)
    .padding(.top, 10)
    .padding(.bottom, Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }
}

struct ReplyField: View {
  let send: (String) async -> Bool
  @State private var draft = ""
  @State private var sending = false
  @FocusState private var typing: Bool

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    HStack(spacing: Space.xs) {
      TextField("Reply", text: $draft, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.desk(.row))
        .lineLimit(1...8)
        .focused($typing)
        .onSubmit(submit)

      VimFieldBadge(focused: typing)

      Button("Send reply", systemImage: "arrow.up", action: submit)
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 11, weight: .bold))
        .foregroundStyle(Palette.onAccent)
        .frame(width: 24, height: 24)
        .background(Palette.accent, in: .circle)
        .opacity(blank ? 0.4 : 1)
        .disabled(sending || blank)
        .hint("Send reply")
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, 6)
    .padding(.vertical, 6)
    .frame(minHeight: 36)
    .background(Palette.text.opacity(0.07), in: shape)
    .overlay { shape.strokeBorder(Palette.borderSubtle) }
    .vimFieldChrome(focused: typing, in: shape, multiline: true, badge: nil)
  }

  private var blank: Bool { draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  private func submit() {
    guard !blank, !sending else { return }

    Task {
      sending = true

      if await send(draft) {
        draft = ""
        typing = false
      }

      sending = false
    }
  }
}

struct ResolveThreadButton: View {
  let thread: GithubThread
  let changing: Bool
  let resolve: (Bool) -> Void

  var body: some View {
    if thread.resolvable == true, !thread.resolved {
      Button("Resolve", systemImage: "checkmark") { resolve(true) }
        .buttonStyle(BoardButtonStyle(small: true))
        .disabled(changing)
    } else if thread.unresolvable == true, thread.resolved {
      Button("Unresolve", systemImage: "arrow.uturn.backward") { resolve(false) }
        .buttonStyle(BoardButtonStyle(small: true))
        .disabled(changing)
    }
  }
}
