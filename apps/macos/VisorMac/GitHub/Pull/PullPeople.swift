import SwiftUI
import VisorKit

struct PullReviewerList: View {
  @Environment(AppModel.self) private var app
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var picking = false
  @State private var removing: GithubReviewer?

  private var open: Bool { detail.pull.state == .open }

  var body: some View {
    BoardCard(
      symbol: "person.2", title: "Reviewers",
      chip: detail.pull.review.badge.map { StageChip(label: $0.label, stage: $0.stage) }
    ) {
      if open {
        Button("Request a reviewer", systemImage: "person.badge.plus") { picking.toggle() }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.muted)
          .buttonStyle(HoverRowStyle(radius: 6))
          .hint("Request a reviewer")
          .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) {
            ReviewerPicker(detail: detail, changed: changed)
          }
      }
    } content: {
      if detail.reviewers.isEmpty {
        Text("No reviewers yet.").font(.system(size: 13)).foregroundStyle(Palette.dim).boardCardRow(minHeight: 47)
      }

      VStack(spacing: 0) {
        ForEach(detail.reviewers) { reviewer in
          row(reviewer)
            .itemActions {
              if open && reviewer.state == .requested {
                Button("Remove reviewer", systemImage: "person.badge.minus") { removing = reviewer }
              } else if open {
                Button("Ask again", systemImage: "arrow.clockwise") { change(.request, reviewer) }
              }
            }
            .confirmationDialog(
              "Take back the review request for \(PullReviewersSection.name(reviewer))?",
              isPresented: $removing.presents(reviewer), titleVisibility: .visible
            ) {
              Button("Remove reviewer", role: .destructive) { change(.remove, reviewer) }
            }
        }
      }
    }
  }

  private func row(_ reviewer: GithubReviewer) -> some View {
    HStack(spacing: Space.sm) {
      PersonPhoto(name: reviewer.team ?? reviewer.login, photo: reviewer.avatar, source: .github, size: 22)
      Text(reviewer.team ?? reviewer.login).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
      Spacer(minLength: Space.xxs)

      if open {
        if reviewer.state == .requested {
          Button("Remove \(PullReviewersSection.name(reviewer))", systemImage: "xmark") { removing = reviewer }
            .labelStyle(.iconOnly)
            .buttonStyle(HoverRowStyle(radius: 6))
            .hint("Remove \(PullReviewersSection.name(reviewer))")
        } else {
          Button("Ask \(PullReviewersSection.name(reviewer)) again", systemImage: "arrow.clockwise") {
            change(.request, reviewer)
          }
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .hint("Ask \(PullReviewersSection.name(reviewer)) again")
        }
      }

      ReviewMark(state: reviewer.state)
    }
    .buttonStyle(.plain)
    .foregroundStyle(Palette.muted)
    .boardCardRow(minHeight: 40)
    .frame(minHeight: 40)
  }

  private func change(_ action: GithubReviewerAction, _ reviewer: GithubReviewer) {
    Task {
      if await PullReviewersSection.change(action, reviewer.login, team: reviewer.team, on: detail.pull, app) {
        await changed()
      }
    }
  }
}

struct PullLabelList: View {
  let detail: GithubPullDetail
  let changed: () async -> Void
  @State private var editing = false

  private var labels: [GithubLabel] { detail.pull.labels }

  var body: some View {
    if !labels.isEmpty || detail.labelable == true {
      BoardCard(symbol: "tag", title: "Labels") {
        if detail.labelable == true {
          Button("Edit labels", systemImage: "gearshape") { editing.toggle() }
            .labelStyle(.iconOnly)
            .foregroundStyle(Palette.muted)
            .buttonStyle(HoverRowStyle(radius: 6))
            .hint("Edit labels")
            .anchoredPopover(isPresented: $editing, arrowEdge: .bottom) {
              LabelPicker(
                repository: detail.pull.repository, number: detail.pull.number, labels: labels, changed: changed)
            }
        }
      } content: {
        Group {
          if labels.isEmpty {
            Text("None yet.").font(.system(size: 13)).foregroundStyle(Palette.dim)
          } else {
            WrappingRow(spacing: Space.xs) { ForEach(labels, id: \.name) { LabelChip(label: $0) } }
          }
        }
        .cardBlock()
      }
    }
  }
}

private struct ReviewMark: View {
  let state: ReviewerState

  var body: some View {
    Group {
      switch state {
      case .approved: Image(systemName: "checkmark").font(.system(size: 12, weight: .bold))
      default: Circle().frame(width: 8, height: 8)
      }
    }
    .foregroundStyle(state.tint)
    .frame(width: 16)
    .accessibilityElement()
    .accessibilityLabel(state.label)
  }
}
