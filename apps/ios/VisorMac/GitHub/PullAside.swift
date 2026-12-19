import SwiftUI
import VisorKit

struct PullAside: View {
  @Environment(AppModel.self) private var app
  let model: PullFilesModel
  let detail: GithubPullDetail
  let mergeNote: String?
  let showChecks: () -> Void

  var body: some View {
    PullReviewerList(detail: detail) { await model.loadPull(app) }
    PullLabelList(detail: detail) { await model.loadPull(app) }

    if let stack = detail.stack { self.stack(stack) }

    checks
    merge

    LinkedWork(target: .pull(url: detail.pull.url))
  }

  @ViewBuilder
  private var checks: some View {
    let passed = detail.checks.count { $0.state == .passed }
    let state = GithubCheckState.together(detail.checks.map(\.state))

    BoardCard(symbol: nil, title: "Checks") {
      Button(action: showChecks) {
        HStack(spacing: Space.xs) {
          CheckGlyph(state: detail.checks.isEmpty ? .none : state, size: 15)
          Text(detail.checks.isEmpty ? "None on the latest commit" : "\(passed) of \(detail.checks.count) passed")
            .font(.system(size: 14)).foregroundStyle(Palette.text)
          Spacer(minLength: 0)
        }
        .boardCardRow(minHeight: 30)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .disabled(detail.checks.isEmpty)
      .help("Show the checks")
    }
  }

  private var merge: some View {
    let pull = detail.pull
    let text =
      switch pull.state {
      case .merged: "Merged into \(pull.base)"
      case .closed: "Closed without merging"
      default:
        switch pull.mergeable {
        case "mergeable": "No conflicts with the base branch"
        case "conflicting": "Conflicts with the base branch"
        default: "Checking for conflicts with the base branch"
        }
      }

    return BoardCard(symbol: nil, title: "Merge") {
      VStack(alignment: .leading, spacing: Space.xs) {
        HStack(spacing: Space.xs) {
          GitBranchGlyph(size: 15).foregroundStyle(pull.conflicts ? Palette.red : Palette.muted)
          Text(text).font(.system(size: 14)).foregroundStyle(pull.conflicts ? Palette.red : Palette.text)
        }

        if let mergeNote, pull.state == .open {
          Text(mergeNote).font(.system(size: 12)).foregroundStyle(Palette.muted)
        }
      }
      .boardCardRow(minHeight: 30)
    }
  }

  private func stack(_ stack: GithubStack) -> some View {
    BoardCard(symbol: nil, title: "Stack \(stack.number.issueReference)") {
      VStack(alignment: .leading, spacing: 2) {
        let parts = Array(stack.pulls.reversed())

        ForEach(Array(parts.enumerated()), id: \.element.id) { index, part in
          let current = part.number == model.number

          HStack(spacing: Space.xs) {
            StackNode(first: index == 0, last: false, reach: 0, current: current) {
              Text("\(part.position)").font(.mono(10))
            }

            NavigationLink(value: Route.pull(model.repository, part.number)) {
              StackPartLabel(part: part, current: current)
            }
            .buttonStyle(.plain)
            .allowsHitTesting(!current)
            .accessibilityAddTraits(current ? .isSelected : [])
          }
          .fixedSize(horizontal: false, vertical: true)
        }

        HStack(spacing: Space.xs) {
          StackNode(first: false, last: true, reach: 0) { GitBranchGlyph(size: 12) }
          BranchChip(name: stack.base)
          Spacer(minLength: 0)
        }
        .frame(height: 32)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Based on \(stack.base)")
      }
    }
  }
}

private struct StackPartLabel: View {
  let part: GithubStack.Part
  let current: Bool

  var body: some View {
    HStack(alignment: .top, spacing: Space.xs) {
      PullGlyph(kind: part.state == .merged ? .merged : part.draft ? .draft : .open, size: 15)
        .foregroundStyle(Palette.stage(part.stage))
        .padding(.top, 2)

      VStack(alignment: .leading, spacing: 0) {
        Text(part.title).font(.system(size: 14)).foregroundStyle(Palette.text).frame(minHeight: 21)
        Text("\(part.number.issueReference) · \(Text(part.branch).font(.mono(12)))").font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .frame(minHeight: 18)
      }
      .lineLimit(1)
      .truncationMode(.tail)

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.xs)
    .padding(.vertical, Space.xs)
    .background(current ? Palette.text.opacity(0.08) : .clear, in: .rect(cornerRadius: Space.rowRadius))
    .contentShape(.rect)
  }
}
