import SwiftUI
import VisorKit

struct PullPreview: View {
  let pull: GithubPull

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.xs) {
        BranchMark(pull: pull, size: 13)
        Text("\(Text(pull.repository).font(.mono(.caption))) \(pull.number.issueReference)")
          .foregroundStyle(Palette.muted)
        Spacer(minLength: Space.xs)
        CheckGlyph(state: pull.checks, size: 12)
      }
      .font(.desk(.caption))

      Text(pull.title).font(.desk(.reading, weight: .semibold)).foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)

      Text(
        "\(pull.author) wants to merge \(Text(pull.branch).font(.mono(.tag))) into \(Text(pull.base).font(.mono(.tag)))"
      )
      .font(.desk(.caption)).foregroundStyle(Palette.muted)
      .fixedSize(horizontal: false, vertical: true)

      HStack(spacing: Space.sm) {
        Text("+\(pull.additions)").foregroundStyle(Palette.green)
        Text("−\(pull.deletions)").foregroundStyle(Palette.red)
        Text(pull.statusLabel).foregroundStyle(Palette.muted)

        if let review = pull.review.badge { StagePill(label: review.label, stage: review.stage) }

        Spacer(minLength: 0)
        Text("updated \(pull.updated.ago)").foregroundStyle(Palette.dim)
      }
      .font(.mono(.tag))

      if !pull.labels.isEmpty {
        WrappingRow(spacing: 6) { ForEach(pull.labels, id: \.name) { LabelChip(label: $0) } }
      }
    }
    .accessibilityElement(children: .combine)
  }
}
